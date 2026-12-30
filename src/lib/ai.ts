import {env} from "./constants";
import {createOpenAI} from "@ai-sdk/openai";
import {generateText, NoTranscriptGeneratedError, Output, transcribe} from "ai";
import {z} from "zod";
import {pipeline} from '@huggingface/transformers';
import {WaveFile} from 'wavefile';

const client = createOpenAI({
    baseURL: env.OPENAI_URL,
    apiKey: env.OPENAI_API_KEY,
});

const transcriptionModel = client.transcription(env.TRANSCRIPTION_MODEL);
const textModel = client.chat(env.TEXT_MODEL);

export async function getTranscription(blob: Blob): Promise<string> {
    if (env.LOCAL_TRANSCRIPTION_MODEL) {
        console.info("Using local Whisper model for transcription:", env.LOCAL_TRANSCRIPTION_MODEL);
        const transcriber = await pipeline('automatic-speech-recognition', env.LOCAL_TRANSCRIPTION_MODEL);
        const arrayBuffer = Buffer.from(await blob.arrayBuffer());
        try {
            const wav = new WaveFile(new Uint8Array(arrayBuffer));
            wav.toBitDepth('32f');
            wav.toSampleRate(16000);
            let audioData: any = wav.getSamples();
            const result = await transcriber(audioData);

            if (result && typeof result === 'object' && 'text' in result) {
                return (result as any).text || "";
            }

            return String(result || "");
        } catch (err) {
            console.error('Error transcribing with local Whisper model:', err);
            throw err;
        }
    }

    try {
        const audioBuffer = Buffer.from(await blob.arrayBuffer());

        const result = await transcribe({
            model: transcriptionModel,
            audio: audioBuffer,
        });

        return result.text || "";
    } catch (error) {
        if (
            NoTranscriptGeneratedError.isInstance(error) ||
            (error instanceof Error && error.name === "AI_NoTranscriptGeneratedError")
        ) {
            console.warn("No transcript generated for audio (e.g. music only or silent audio):", error);
            return "";
        }
        console.error("Error in getTranscription (AI SDK):", error);
        throw new Error("Failed to transcribe audio via API");
    }
}

export async function generateRecipeFromAI(
    transcription: string,
    description: string,
    postURL: string,
    thumbnail: string,
    extraPrompt: string,
    tags: string[],
    images: string[],
) {
    const schema = Output.object({
        schema: z.object({
            "@context": z.literal("https://schema.org"),
            "@type": z.literal("Recipe"),
            name: z.string(),
            image: z.string().nullable(),
            url: z.string().nullable(),
            description: z.string(),
            // Groups ("For the marinade", "For the sauce", ...). A recipe
            // without groups is one group with title null.
            ingredientGroups: z.array(
                z.object({
                    title: z.string().nullable(),
                    ingredients: z.array(z.string()),
                })
            ),
            instructionGroups: z.array(
                z.object({
                    title: z.string().nullable(),
                    steps: z.array(z.string()),
                })
            ),
            keywords: z.array(z.string()).nullable(),
            nutrition: z.object({
                "@type": z.literal("NutritionInformation"),
                calories: z.string().nullable(),
                carbohydrateContent: z.string().nullable(),
                proteinContent: z.string().nullable(),
                fatContent: z.string().nullable(),
                cholesterolContent: z.string().nullable(),
                fiberContent: z.string().nullable(),
                sugarContent: z.string().nullable(),
                sodiumContent: z.string().nullable(),
            }).nullable()
        }),
    });

    try {
        const hasTranscription = Boolean(transcription?.trim());
        const transcriptionContent = hasTranscription
            ? transcription.trim()
            : "The video doesn't have any audio to transcribe";

        const userPrompt = `<Metadata>
            Post URL: ${postURL}
            Description: ${description}
            Thumbnail: ${thumbnail}
        </Metadata>

        <Transcription>
        ${transcriptionContent}
        </Transcription>
        ${
            tags && tags.length > 0 && Array.isArray(tags)
                ? `<keywords>${tags.join(", ")}</keywords>`
                : ""
        }

        ${
            tags && tags.length > 0 && !Array.isArray(tags)
                ? `<keywords>${tags}</keywords>`
                : ""
        }

        Use the thumbnail for the image field and the post URL for the url field.
        Extract ingredients and instructions clearly${hasTranscription ? "." : " from the description, images, and metadata."}
        Output must be valid JSON-LD Schema.org Recipe format.
        If the recipe groups its ingredients or steps (for example "For the marinade", "For the gravy"),
        keep those groups, in order, each with its title; never put a group title in the list as an ingredient or step.
        If there are no groups, return a single group with title null.
        ${
            extraPrompt.length > 1
                ? ` Also the user requests that:
        ${extraPrompt}`
                : ""
        }
        `;

        const {output} = await generateText({
            model: textModel,
          output: schema,
          allowSystemInMessages: true,
            messages: [
                {
                    role: "system",
                    content: "You are an expert chef assistant. Review the provided recipe information (such as description, metadata, images, and audio transcription if available) and extract or refine the recipe for clarity, conciseness, and accuracy.\n" +
                        "Ensure ingredients and instructions are well-formatted and easy to follow.\n" +
                        "Correct any obvious errors or omissions.\n" +
                        "Output must be valid JSON-LD Schema.org Recipe format.\n" +
                        "Return unavailable optional values as null instead of omitting them.\n" +
                        "Do not invent nutrition values; use null for nutrition fields that are not reliably available, or null for nutrition if no reliable nutrition data is present.\n" +
                        "Preserve any supplied keywords exactly. If no keywords are supplied, return keywords as null."
                },
                {
                    role: "user",
                    content: [
                        {
                            type: "text" as const,
                            text: userPrompt,
                        },
                        ...images.filter(img => img).map(img => ({
                            type: "image" as const,
                            image: img,
                        }))
                    ],
                }
            ],
        });
        return toRecipe(output);
    } catch
        (error) {
        console.error("Error generating recipe with AI:", error);
        throw new Error("Failed to generate recipe structure");
    }
}

export type recipeSections = {
    ingredients: { title: string | null; count: number }[];
    instructions: { title: string | null; count: number }[];
};

type aiRecipe = {
    ingredientGroups: { title: string | null; ingredients: string[] }[];
    instructionGroups: { title: string | null; steps: string[] }[];
    [key: string]: unknown;
};

/**
 * The AI returns grouped ingredients and steps. Mealie's import takes the
 * flat schema.org lists, so flatten them, and keep where each group starts
 * so the section titles can be set on the recipe afterwards.
 */
export function toRecipe(output: aiRecipe) {
    const { ingredientGroups, instructionGroups, ...rest } = output;
    const ing = (ingredientGroups || []).map((g) => ({
        title: g.title?.trim() || null,
        items: (g.ingredients || []).map((i) => i.trim()).filter(Boolean),
    })).filter((g) => g.items.length);
    const ins = (instructionGroups || []).map((g) => ({
        title: g.title?.trim() || null,
        items: (g.steps || []).map((i) => i.trim()).filter(Boolean),
    })).filter((g) => g.items.length);
    const recipe = {
        ...rest,
        recipeIngredient: ing.flatMap((g) => g.items),
        recipeInstructions: ins.flatMap((g) => g.items.map((text) => ({ "@type": "HowToStep", text }))),
    };
    const sections: recipeSections = {
        ingredients: ing.map((g) => ({ title: g.title, count: g.items.length })),
        instructions: ins.map((g) => ({ title: g.title, count: g.items.length })),
    };
    return { recipe, sections };
}
