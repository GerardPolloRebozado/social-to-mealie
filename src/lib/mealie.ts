import { env } from "@//lib/constants";
import emojiStrip from "emoji-strip";
import type { recipeInfo, recipeResult } from "./types";
import type { recipeSections } from "./ai";

export async function postRecipe(recipeData: any) {
    try {
        const payloadData =
            typeof recipeData === "string"
                ? recipeData
                : JSON.stringify(recipeData);

        const res = await fetch(
            `${env.MEALIE_URL}/api/recipes/create/html-or-json`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${env.MEALIE_API_KEY}`,
                },
                body: JSON.stringify({
                    includeTags: true,
                    data: payloadData,
                }),
                signal: AbortSignal.timeout(120000),
            },
        );

        if (!res.ok) {
            const errorText = await res.text();
            console.error(`${res.status} ${res.statusText} - ${errorText}`);
            throw new Error("Failed to create recipe");
        }
        const body = await res.json();
        console.log("Recipe response:", body);
        return body;
    } catch (error: any) {
        if (error.name === "AbortError") {
            console.error(
                "Timeout creating mealie recipe. Report this issue on Mealie GitHub.",
            );
            throw new Error(
                `Timeout creating mealie recipe. Report this issue on Mealie GitHub. Input URL: ${env.MEALIE_URL}`,
            );
        }
        console.error("Error in postRecipe:", error);
        throw new Error(error.message);
    }
}

export async function getRecipe(recipeSlug: string): Promise<recipeResult> {
    const res = await fetch(`${env.MEALIE_URL}/api/recipes/${recipeSlug}`, {
        method: "GET",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${env.MEALIE_API_KEY}`,
        },
    });

    const body = await res.json();
    if (!res.ok) throw new Error("Failed to get recipe");

    return {
        name: body.name,
        description: body.description,
        imageUrl: `${env.EXTERNAL_MEALIE_URL || env.MEALIE_URL}/api/media/recipes/${body.id}/images/original.webp`,
        url: `${env.EXTERNAL_MEALIE_URL || env.MEALIE_URL}/g/${env.MEALIE_GROUP_NAME}/r/${recipeSlug}`,
    };
}

/**
 * Put the group titles ("For the marinade", ...) on the recipe Mealie just
 * created: Mealie shows an ingredient's or step's title as a section header
 * above it. Only done when Mealie kept exactly as many ingredients/steps as
 * were sent, so the titles can't end up in the wrong place.
 */
export async function applySections(recipeSlug: string, sections: recipeSections) {
    const titled = (groups: recipeSections["ingredients"]) => groups.some((g) => g.title);
    if (!titled(sections.ingredients) && !titled(sections.instructions)) return;

    const headers = {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.MEALIE_API_KEY}`,
    };
    const res = await fetch(`${env.MEALIE_URL}/api/recipes/${recipeSlug}`, { headers });
    if (!res.ok) throw new Error(`Failed to read recipe for sections: ${res.status}`);
    const recipe = await res.json();

    const place = (items: any[] | undefined, groups: recipeSections["ingredients"], what: string) => {
        if (!titled(groups) || !Array.isArray(items)) return null;
        const total = groups.reduce((n, g) => n + g.count, 0);
        if (items.length !== total) {
            console.warn(`Sections: Mealie has ${items.length} ${what}, expected ${total}; not adding section titles`);
            return null;
        }
        let i = 0;
        for (const g of groups) {
            items[i] = { ...items[i], title: g.title || "" };
            i += g.count;
        }
        return items;
    };

    const patch: Record<string, unknown> = {};
    const ing = place(recipe.recipeIngredient, sections.ingredients, "ingredients");
    const ins = place(recipe.recipeInstructions, sections.instructions, "steps");
    if (ing) patch.recipeIngredient = ing;
    if (ins) patch.recipeInstructions = ins;
    if (!Object.keys(patch).length) return;

    const upd = await fetch(`${env.MEALIE_URL}/api/recipes/${recipeSlug}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify(patch),
    });
    if (!upd.ok) throw new Error(`Failed to set sections: ${upd.status} ${await upd.text()}`);
    console.log("Section titles added:", Object.keys(patch).join(", "));
}
