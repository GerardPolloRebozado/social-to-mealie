import { env } from "@//lib/constants";
import type { MealieOwner, recipeResult } from "./types";

export async function postRecipe(recipeData: any, owner?: MealieOwner) {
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

        // Multi-household: hand the new recipe to the logged-in user's household.
        const ownerNotSet = owner ? !(await moveRecipeToOwner(body, owner)) : false;
        return { slug: body as string, ownerNotSet };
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

// Returns false if the recipe is still owned by the MEALIE_API_KEY user.
async function moveRecipeToOwner(slug: string, owner: MealieOwner): Promise<boolean> {
    try {
        const res = await fetch(`${env.MEALIE_URL}/api/recipes/${slug}`, {
            method: "PATCH",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${env.MEALIE_API_KEY}`,
            },
            body: JSON.stringify({
                userId: owner.userId,
                householdId: owner.householdId,
            }),
        });
        if (!res.ok) throw new Error(`${res.status} - ${await res.text()}`);
        const recipe = await res.json();
        // Mealie v3.29 to v3.31 answer 200 but keep the old owner.
        if (recipe.userId !== owner.userId || recipe.householdId !== owner.householdId) {
            throw new Error("Mealie ignored the new owner. Mealie v3.29 to v3.31 do this, use another version.");
        }
        return true;
    } catch (error) {
        console.error(`Could not change the owner of ${slug}:`, error);
        return false;
    }
}

export async function getRecipe(recipeSlug: string, groupSlug?: string): Promise<recipeResult> {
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
        url: `${env.EXTERNAL_MEALIE_URL || env.MEALIE_URL}/g/${groupSlug || env.MEALIE_GROUP_NAME}/r/${recipeSlug}`,
    };
}
