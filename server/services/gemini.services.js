
import axios from "axios"

const sleep = ms =>
    new Promise(resolve => setTimeout(resolve, ms))

export const askAi = async (messages) => {
    if (!Array.isArray(messages) || messages.length === 0) {
        throw new Error("Message array is empty.")
    }

    if (!process.env.GEMINI_API_KEY) {
        throw new Error("Gemini API key is missing.")
    }

    const systemMessages = messages
        .filter(msg => msg.role === "system")
        .map(msg => msg.content)
        .join("\n")

    const contents = messages
        .filter(msg => msg.role !== "system")
        .map(msg => ({
            role: msg.role === "assistant" ? "model" : "user",
            parts: [{ text: msg.content }]
        }))

    const requestBody = {
        contents,
        generationConfig: {
            responseMimeType: "application/json"
        }
    }

    if (systemMessages) {
        requestBody.systemInstruction = {
            parts: [{ text: systemMessages }]
        }
    }

    const url =
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent"

    for (let attempt = 1; attempt <= 3; attempt++) {
        try {
            const response = await axios.post(
                url,
                requestBody,
                {
                    headers: {
                        "x-goog-api-key": process.env.GEMINI_API_KEY,
                        "Content-Type": "application/json"
                    },
                    timeout: 60000
                }
            )

            const content =
                response?.data?.candidates?.[0]?.content?.parts
                    ?.map(part => part.text || "")
                    .join("")

            if (!content?.trim()) {
                throw new Error("Gemini returned an empty response.")
            }

            return content.trim()

        } catch (error) {
            const status = error.response?.status

            console.error(`Gemini API Error (Attempt ${attempt}/3):`, {
                status,
                message:
                    error.response?.data?.error?.message ||
                    error.message
            })

            const retryable =
                status === 429 ||
                status === 500 ||
                status === 502 ||
                status === 503 ||
                status === 504 ||
                !status

            if (retryable && attempt < 3) {
                await sleep(attempt * 2000)
                continue
            }

            if (status === 429) {
                throw new Error(
                    "Gemini usage limit reached. Please try again later."
                )
            }

            if (status === 503 || status === 502 || status === 504) {
                throw new Error(
                    "AI service is temporarily busy. Please try again in a moment."
                )
            }

            throw new Error(
                "Unable to analyze your request right now. Please try again."
            )
        }
    }
}
