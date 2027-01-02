<p align="center">
<img width="150" src="./public/android-chrome-512x512.png" alt="logo" />
</p>

# Social Media to Mealie

Have you found a recipe on social media and don’t want to write it out yourself? This tool lets you import recipes from
videos directly into [Mealie](https://github.com/mealie-recipes/mealie).

**Tested social media platforms:**

- Instagram
- TikTok
- Facebook
- YouTube Shorts
- Pinterest

Other sites may work as well, since the tool uses `yt-dlp` to download videos. If you encounter issues with other
websites, please open an issue. If you have an error with any of this sites, please ensure you have the latest version of yt-dlp as usually this website make changes that break yt-dlp.
You can do that by removing the container so it fetches yt-dlp again.

> **Note:** If you receive a `BAD_RECIPE` error, it may be due to Mealie’s recipe parsing. If you find a better prompt
> or solution, feel free to open an issue or PR!

## Features

- Import posts into Mealie with a link and a click
- [iOS Shortcut v0.4](https://www.icloud.com/shortcuts/2bbc4c037d6a4383bc5ff6e60715f2dc) for easy importing
- PWA support, to allow sharing links to the app from mobile devices for quick importing.

## Screenshot

![Screenshot of the web interface](./public/screenshot.png "Screenshot of the web interface")

## Requirements

- [Mealie 1.9.0+](https://github.com/mealie-recipes/mealie) with AI provider
  configured ([docs](https://docs.mealie.io/documentation/getting-started/installation/open-ai/))
- [Docker](https://docs.docker.com/engine/install/)

## Deployment

<details open>
    <summary>Docker Compose</summary>

1. Create a `docker-compose.yml` file based on the [docker-compose.example.yml](https://github.com/GerardPolloRebozado/social-to-mealie/blob/main/docker-compose.example.yml)
   in the repo and fill in the required environment variables.
   If you prefer having them in a separate file you can create a `.env` file based on the [example.env](https://github.com/GerardPolloRebozado/social-to-mealie/blob/main/example.env).

2. **Start the service with Docker Compose:**

    ```sh
    docker-compose up -d
    ```

    </details>

<details>
    <summary>Docker Run</summary>

```sh
docker run --restart unless-stopped --name social-to-mealie \
  -e OPENAI_URL=https://api.openai.com/v1 \
  -e OPENAI_API_KEY=sk-... \
  -e TRANSCRIPTION_MODEL=whisper-1 \
  -e MEALIE_URL=https://mealie.example.com \
  -e MEALIE_API_KEY=ey... \
  -e MEALIE_GROUP_NAME=home \
  -p 4000:3000 \
  --security-opt no-new-privileges:true \
  ghcr.io/gerardpollorebozado/social-to-mealie:latest
```

</details>

<details>
    <summary>Local Development</summary>

1. Clone the repository and install dependencies:

    ```sh
    git clone https://github.com/GerardPolloRebozado/social-to-mealie.git
    cd social-to-mealie
    npm install
    ```

2. Create a `.env` file based on `example.env` and fill in your values:

    ```sh
    cp example.env .env
    ```

3. Create an empty `cookies.txt` file (required by the volume mount if defined in `docker-compose.yml`):

    ```sh
    touch cookies.txt
    ```

4. Build and start the container locally:

    ```sh
    docker compose build
    docker compose up -d
    ```

    The app will be available at `http://localhost:4000`.

5. To view logs:

    ```sh
    docker logs -f social-to-mealie
    ```

</details>

> [!TIP]
> In order to be able to install the PWA the app needs to have HTTPS, you can use a reverse proxy like caddy or nginx,
> but be careful as opening this app to the internet as it will allow anyone to submit recipes to your Mealie instance.
> I recommend adding a small log in or IP whitelist

## Environment Variables

| Variable                  | Required | Default                     | Description                                                                                                                                  |
| ------------------------- | -------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| OPENAI_URL                | Yes      | `https://api.openai.com/v1` | URL for the OpenAI API or a compatible one                                                                                                   |
| OPENAI_API_KEY            | Yes      | —                           | API key for OpenAI or a compatible one                                                                                                       |
| TRANSCRIPTION_MODEL       | No       | `whisper-1`                 | Whisper model to use, required when the local one is not filled                                                                              |
| LOCAL_TRANSCRIPTION_MODEL | No       | —                           | Model ID from hugging face to use for local audio to text transcription, required when the provider doesn't support transcriptions API       |
| TEXT_MODEL                | Yes      | `gpt-5-mini`                | Text model to use for recipe generation                                                                                                      |
| MEALIE_URL                | Yes      | `http://localhost:9000`     | URL of your Mealie instance                                                                                                                  |
| EXTERNAL_MEALIE_URL       | No       | -                           | Optional, this will be the URL used when showing the result of the recipe, not needed if the `MEALIE_URL` is already a public accessible URL |
| MEALIE_API_KEY            | Yes      | —                           | API key for Mealie                                                                                                                           |
| MEALIE_GROUP_NAME         | No       | `home`                      | Mealie group name                                                                                                                            |
| EXTRA_PROMPT              | No       | —                           | Additional instructions for AI, such as language translation                                                                                 |
| YTDLP_VERSION             | No       | `latest`                    | Version of yt-dlp to use                                                                                                                     |
| PORT                      | No       | `4000`                      | Host port to expose the app on                                                                                                               |
| COOKIES                   | No       | —                           | Path to a cookies.txt (Netscape format) for yt-dlp, e.g. `/app/cookies.txt` mounted as a volume. Needed for protected content and for comments. When Instagram refuses it: `/cookies-help.html` in the app |
| CREATOR_COMMENTS          | No       | `true`                      | With COOKIES set: add the comments the creator wrote on their own post (e.g. "full recipe in the pinned comment") to what the AI gets. `false` to skip |

## Tested AI providers compatibility

- OpenAI
- GroqAI

## Partial support

Because theese providers don't support the transcriptions API it requires LOCAL_TRANSCRIPTION_MODEL to be set, recommended model: `Xenova/whisper-base`, you can use any model that is compatible with the ONNX runtime from hugging face

- llmstudio
- ollama

Some recommended models for local AI are:

- `qwen3-vl:8b`
- `gemma-3-12b`

If you want to use another model the model needs to have tools support and vision capabilities.
If you want better results use the same models but in larger variants.

It can work with any other provider that is compatible with the OpenAI API, if you find any issues please open an issue.

[![Star History Chart](https://app.repohistory.com/api/svg?repo=GerardPolloRebozado/social-to-mealie&type=Date&background=0D1117&color=f86262)](https://app.repohistory.com/star-history)
