// Looks things up on the web through Tavily. Set a free TAVILY_API_KEY for this (1,000
// searches a month, no card). Without one it still tries, but that limit is shared by
// everyone on the same internet address, so on a hosting service it is often used up.
// https://docs.tavily.com/documentation/keyless
const URL = "https://api.tavily.com/search";
const TIMEOUT_MS = 8000;
const TOPICS = ["general", "news", "finance"];

// How Gemini is told about it
export const searchTool = {
    name: "search_web",
    description: "Search the web for current information, such as news, scores, prices, weather, or any fact to check.",
    parameters: {
        type: "OBJECT",
        properties: {
            query: {
                type: "STRING",
                description: "What to search for, in English, with the place and the full date when they matter.",
            },
            topic: { type: "STRING", enum: TOPICS, description: "news for recent events, finance for markets, else general." },
        },
        required: ["query"],
    },
};

const reasonFor = (status) => {
    if (status === 401) return "TAVILY_API_KEY is not valid";
    if (status === 429 || status === 432 || status === 433) return "the free search limit is used up for now";
    return `the search service answered with error ${status}`;
};

// Returns { answer, results: [{ title, url, content, date }] }, or throws with a reason
export const searchWeb = async ({ query, topic }, { apiKey, signal, fetchImpl = fetch }) => {
    const text = typeof query === "string" ? query.trim().slice(0, 300) : "";
    if (!text) throw new Error("no search words were given");

    const response = await fetchImpl(URL, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : { "X-Tavily-Access-Mode": "keyless" }),
        },
        body: JSON.stringify({
            query: text,
            topic: TOPICS.includes(topic) ? topic : "general",
            include_answer: "basic",
            max_results: 5,
        }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
    });
    if (!response.ok) throw new Error(reasonFor(response.status));

    const { answer, results } = await response.json();
    return {
        answer: answer || "",
        results: (results || []).slice(0, 5).map(({ title, url, content, published_date: date }) => ({
            title, url, content: String(content || "").slice(0, 600), ...(date && { date }),
        })),
    };
};
