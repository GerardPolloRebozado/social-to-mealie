import { getRecipe, postRecipe } from "@/lib/mealie";
import type { MealieOwner, progressType, socialMediaResult } from "@/lib/types";
import { generateRecipeFromAI, getTranscription } from "@/lib/ai";
import { env } from "@/lib/constants";
import { downloadMediaWithYtDlp } from "@/lib/yt-dlp";
import { getSession, mapUsersEnabled } from "@/auth";
import { findMealieOwnerByKey } from "@/lib/mealie-users";

interface RequestBody {
    url: string;
    tags: string[];
}

// Only an absolute http(s) URL is passed on to the downloaders; anything else is refused before they run.
function parseMediaUrl(url: unknown): string {
    if (typeof url !== "string") {
        throw new Error("Please provide a valid http(s) URL");
    }
    let parsed: URL;
    try {
        parsed = new URL(url.trim());
    } catch {
        throw new Error("Please provide a valid http(s) URL");
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error("Please provide a valid http(s) URL");
    }
    return parsed.href;
}

async function handleRequest(
    rawUrl: unknown,
    tags: string[],
    isSse: boolean,
    controller?: ReadableStreamDefaultController,
    owner?: MealieOwner
) {
    const encoder = new TextEncoder();
    let socialMediaResult: socialMediaResult;
    let transcription = "";

    const progress: progressType = {
        videoDownloaded: null,
        audioTranscribed: null,
        recipeCreated: null,
    };

    try {
        const url = parseMediaUrl(rawUrl);
        if (isSse && controller) {
            controller.enqueue(
                encoder.encode(`data: ${JSON.stringify({ progress })}\n\n`)
            );
        }
        socialMediaResult = await downloadMediaWithYtDlp(url);

        const hasUsableContent =
            socialMediaResult.blob ||
            (socialMediaResult.images && socialMediaResult.images.length > 0) ||
            (socialMediaResult.thumbnail && socialMediaResult.thumbnail !== "notfound");

        if (!hasUsableContent) {
            throw new Error("Could not extract any media or metadata from the provided URL");
        }

        progress.videoDownloaded = true;

        if (isSse && controller) {
            controller.enqueue(
                encoder.encode(`data: ${JSON.stringify({ progress })}\n\n`)
            );
        }
        if (socialMediaResult.blob) {
            transcription = await getTranscription(socialMediaResult.blob);
            progress.audioTranscribed = true;
            if (isSse && controller) {
                controller.enqueue(
                    encoder.encode(`data: ${JSON.stringify({ progress })}\n\n`)
                );
            }
        }

        // Generate recipe JSON using AI
        const recipe = await generateRecipeFromAI(
            transcription,
            socialMediaResult.description,
            url,
            socialMediaResult.thumbnail,
            env.EXTRA_PROMPT || "",
            tags,
            socialMediaResult.images
        );

        console.log("Posting recipe to Mealie", recipe);
        const { slug, ownerNotSet } = await postRecipe(recipe, owner);
        const createdRecipe = { ...(await getRecipe(slug, owner?.groupSlug)), ownerNotSet };
        console.log("Recipe created");
        progress.recipeCreated = true;
        if (isSse && controller) {
            controller.enqueue(
                encoder.encode(`data: ${JSON.stringify({ progress })}\n\n`)
            );
            controller.enqueue(
                encoder.encode(`data: ${JSON.stringify(createdRecipe)}\n\n`)
            );
            controller.close();
            return;
        }
        return new Response(JSON.stringify({ createdRecipe, progress }), {
            status: 200,
        });
    } catch (error: any) {
        if (isSse && controller) {
            progress.recipeCreated = false;
            controller.enqueue(
                encoder.encode(
                    `data: ${JSON.stringify({
                        error: error.message,
                        progress,
                    })}\n\n`
                )
            );
            controller.close();
            return;
        }
        return new Response(
            JSON.stringify({ error: error.message, progress }),
            { status: 500 }
        );
    }
}

export async function POST(req: Request) {
    const body: RequestBody = await req.json();
    const url = body.url;
    const tags = body.tags;
    const contentType = req.headers.get("Content-Type");

    const owner = mapUsersEnabled
        ? ((await getSession(req.headers))?.owner ?? (await findMealieOwnerByKey(req.headers)))
        : undefined;
    // Without an owner, the recipe would end up in the admin's household.
    if (mapUsersEnabled && !owner) return Response.json({ error: "Unauthorized" }, { status: 401 });

    if (contentType === "text/event-stream") {
        const stream = new ReadableStream({
            async start(controller) {
                await handleRequest(url, tags, true, controller, owner);
            },
        });

        return new Response(stream, {
            headers: {
                "Content-Type": "text/event-stream",
                "Cache-Control": "no-cache",
                Connection: "keep-alive",
            },
        });
    }
    return handleRequest(url, tags, false, undefined, owner);
}
