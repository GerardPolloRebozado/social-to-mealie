import { env } from "@/lib/constants";
import type { socialMediaResult } from "@/lib/types";
import { YtDlp, type VideoInfo } from "ytdlp-nodejs";
import fs from "fs";
import path from "path";
import os from "os";
import { execFile } from "child_process";
import { promisify } from "util";
import {downloadMediaWithGalleryDl} from "@/lib/gallery-dl";

const execFileAsync = promisify(execFile);
const writeFileAsync = promisify(fs.writeFile);
const readFileAsync = promisify(fs.readFile);
const unlinkAsync = promisify(fs.unlink);

const ytdlp = new YtDlp({
    ffmpegPath: env.FFMPEG_PATH,
    binaryPath: env.YTDLP_PATH,
});

async function convertBufferToWav(inputBuffer: Uint8Array, fileExt: string = ""): Promise<Buffer> {
    const tempDir = os.tmpdir();
    // The extension comes from the media's metadata: keep it only if it is a plain extension, so the file name stays
    // inside the temporary directory.
    const bareExt = fileExt.replace(/^\./, '');
    const ext = /^[a-z0-9]{1,10}$/i.test(bareExt) ? `.${bareExt}` : '';
    const inputPath = path.join(tempDir, `input-${Date.now()}${ext}`);
    const outputPath = path.join(tempDir, `output-${Date.now()}.wav`);

    await writeFileAsync(inputPath, inputBuffer);

    try {
        // Arguments, not a shell command line: nothing in the paths is interpreted by a shell.
        await execFileAsync(env.FFMPEG_PATH, [
            "-y", "-i", inputPath, "-acodec", "pcm_s16le", "-ac", "1", "-ar", "16000", "-f", "wav", outputPath,
        ]);
        const buffer = await readFileAsync(outputPath);

        if (buffer.length < 44 || buffer.subarray(0, 4).toString() !== 'RIFF') {
             console.error("Generated WAV file is invalid or too small");
        }
        return buffer;
    } catch (error) {
        console.error("Error converting audio to WAV:", error);
        throw new Error("Failed to convert audio to WAV");
    } finally {
        try { await unlinkAsync(inputPath); } catch {}
        try { await unlinkAsync(outputPath); } catch {}
    }
}

type ytComment = { author?: string; author_id?: string; text?: string; parent?: string };

const MAX_COMMENT_CHARS = 8000;

/**
 * Creators often write "full recipe in the pinned comment". Instagram only
 * returns that comment to a signed-in account (COOKIES). Add the comments the
 * creator wrote on their own post to the description the AI gets.
 */
export function withCreatorComments(
    description: string,
    metadata: { comments?: ytComment[]; channel?: string; uploader_id?: string },
): string {
    const owners = new Set(
        [metadata.channel, metadata.uploader_id].filter((v): v is string => !!v).map((v) => v.toLowerCase()),
    );
    if (!owners.size || !metadata.comments?.length) return description;
    const own = metadata.comments
        .filter((c) => c.text && c.author && owners.has(c.author.toLowerCase()))
        .filter((c) => !c.parent || c.parent === "root")
        .map((c) => (c.text as string).trim())
        .filter((t) => t && !description.includes(t));
    if (!own.length) return description;
    let extra = own.join("\n\n");
    if (extra.length > MAX_COMMENT_CHARS) extra = extra.slice(0, MAX_COMMENT_CHARS);
    console.log(`Adding ${own.length} comment(s) by the creator to the description`);
    return `${description}\n\nThe creator also wrote in the comments:\n${extra}`;
}

async function fetchWithYtDlp(url: string, cookies: string): Promise<socialMediaResult> {
    // Get video metadata first; with cookies (a signed-in account) also the
    // comments, so a recipe the creator put in a (pinned) comment is found
    const withComments = env.CREATOR_COMMENTS && !!cookies;
    const metadata = (await ytdlp.getInfoAsync(url, {
        ...(cookies ? { cookies } : {}),
        ...(withComments ? { writeComments: true } : {}),
    })) as VideoInfo & { comments?: ytComment[]; channel?: string; uploader_id?: string };

    // Get audio stream as a file/buffer
    const audioFile = await ytdlp.getFileAsync(url, {
        format: { filter: "audioonly" },
        ...(cookies ? { cookies } : {}),
    });

    const buffer = await audioFile.bytes();
    const wavBuffer = await convertBufferToWav(buffer, metadata.ext);

    return {
        blob: new Blob([new Uint8Array(wavBuffer)], { type: "audio/wav" }),
        thumbnail: metadata.thumbnail,
        description: withCreatorComments(metadata.description || "No description found", metadata),
        title: metadata.title,
        images: [],
        warnings: [],
    };
}

export async function downloadMediaWithYtDlp(
    url: string
): Promise<socialMediaResult> {
    try {
        return await fetchWithYtDlp(url, env.COOKIES);
    } catch (error) {
        // Cookies that no longer work (session ended, account blocked) make
        // every request fail, even for posts anyone can see. Try once without
        // them, and tell the user the cookies need renewing.
        if (env.COOKIES) {
            console.warn("yt-dlp failed with cookies, retrying without them:", error);
            try {
                const result = await fetchWithYtDlp(url, "");
                console.warn("yt-dlp worked without cookies: the cookies file needs renewing");
                result.warnings = [...(result.warnings || []), "cookiesFailed"];
                return result;
            } catch (retryError) {
                console.warn("yt-dlp also failed without cookies:", retryError);
            }
        } else {
            console.warn("yt-dlp failed:", error);
        }
        console.warn("Falling back to gallery-dl");
        try {
            return await downloadMediaWithGalleryDl(url);
        } catch (galleryError) {
            console.error("gallery-dl also failed:", galleryError);
            throw new Error("Failed to download media or metadata with both yt-dlp and gallery-dl");
        }
    }
}
