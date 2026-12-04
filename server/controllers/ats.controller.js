import fs from "fs/promises"
import path from "path"
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs"
import mammoth from "mammoth"
import { askAi } from "../services/gemini.services.js"
import { fileURLToPath, pathToFileURL } from "url"

const MAX_FILE_SIZE = 10 * 1024 * 1024

const normalize = (value = "") =>
    String(value)
        .toLowerCase()
        .replace(/&/g, " and ")
        .replace(/[^a-z0-9+#.]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()

const cleanText = (value = "") =>
    String(value)
        .replace(/\r/g, "\n")
        .replace(/[ \t]+/g, " ")
        .replace(/\n{3,}/g, "\n\n")
        .trim()

const safeArray = value => Array.isArray(value) ? value : []

const safeScore = value => {
    const score = Number(value)
    return Number.isFinite(score)
        ? Math.max(0, Math.min(100, score))
        : 0
}

const uniqueStrings = (items, limit = 8) => {
    const seen = new Set()

    return safeArray(items)
        .map(item => {
            if (typeof item === "string") return item.trim()

            if (item && typeof item === "object") {
                return String(
                    item.recommendation ||
                    item.description ||
                    item.text ||
                    ""
                ).trim()
            }

            return ""
        })
        .filter(item => {
            const key = normalize(item)
            if (!key || seen.has(key)) return false
            seen.add(key)
            return true
        })
        .slice(0, limit)
}

const parseAIJson = response => {
    if (typeof response === "object" && response !== null) {
        if (response.choices?.[0]?.message?.content) {
            response = response.choices[0].message.content
        } else if (response.content) {
            response = response.content
        } else {
            return response
        }
    }

    const text = String(response || "")
        .replace(/```json/gi, "")
        .replace(/```/g, "")
        .trim()

    const start = text.indexOf("{")
    const end = text.lastIndexOf("}")

    if (start === -1 || end === -1 || end < start) {
        throw new Error("AI returned an invalid JSON response")
    }

    return JSON.parse(text.slice(start, end + 1))
}

const extractPdfText = async buffer => {
    const standardFontDataUrl = pathToFileURL(
        path.resolve(
            path.dirname(fileURLToPath(import.meta.url)),
            "../../node_modules/pdfjs-dist/standard_fonts/"
        ) + path.sep
    ).href

    const pdf = await pdfjsLib.getDocument({
        data: new Uint8Array(buffer),
        useSystemFonts: true,
        standardFontDataUrl
    }).promise

    const pages = []

    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
        const page = await pdf.getPage(pageNumber)
        const content = await page.getTextContent()
        const lines = new Map()

        for (const item of content.items) {
            if (!item.str?.trim()) continue

            const y = Math.round(item.transform?.[5] || 0)
            const x = item.transform?.[4] || 0

            if (!lines.has(y)) lines.set(y, [])

            lines.get(y).push({
                x,
                text: item.str.trim()
            })
        }

        const pageLines = [...lines.entries()]
            .sort((a, b) => b[0] - a[0])
            .map(([, items]) =>
                items
                    .sort((a, b) => a.x - b.x)
                    .map(item => item.text)
                    .join(" ")
            )

        pages.push(pageLines.join("\n"))
    }

    return cleanText(pages.join("\n\n"))
}

const extractResumeText = async file => {
    if (!file) throw new Error("Please upload your resume")

    if (file.size > MAX_FILE_SIZE) {
        throw new Error("Resume file must be smaller than 10 MB")
    }

    const extension = path.extname(file.originalname || "").toLowerCase()
    let buffer = file.buffer

    if (!buffer && file.path) {
        buffer = await fs.readFile(file.path)
    }

    if (!buffer) {
        throw new Error("Unable to read the uploaded resume")
    }

    if (extension === ".pdf") {
        return extractPdfText(buffer)
    }

    if (extension === ".docx") {
        const result = await mammoth.extractRawText({ buffer })
        return cleanText(result.value)
    }

    throw new Error("Only PDF and DOCX resume files are supported")
}


const COMMON_EQUIVALENTS = {
    javascript: ["ecmascript"],
    python: ["python 3", "python programming"],
    "rest api": ["rest apis", "restful api", "restful apis"],
    "api development": ["api design", "rest api development"],
    "machine learning": ["machine-learning"],
    "artificial intelligence": ["artificial-intelligence"],
    "natural language processing": ["natural-language-processing"],
    "large language models": ["large language model"],
    "retrieval augmented generation": ["retrieval-augmented-generation"],
    "microsoft excel": ["excel"],
    "microsoft powerpoint": ["powerpoint"],
    "microsoft word": ["ms word"],
    "customer support": ["customer service"],
    "talent acquisition": ["recruitment"],
    "data analytics": ["data analysis"],
    "problem solving": ["problem-solving"],
    "team collaboration": ["teamwork"]
}

const hasPhrase = (source, phrase) => {
    const normalizedSource = ` ${normalize(source)} `
    const normalizedPhrase = normalize(phrase)

    return normalizedPhrase
        ? normalizedSource.includes(` ${normalizedPhrase} `)
        : false
}

const findEvidence = (resumeText, evidence) => {
    if (!evidence || !resumeText) return false

    const normalizedResume = normalize(resumeText)
    const normalizedEvidence = normalize(evidence)

    if (normalizedEvidence.length < 3) return false

    return normalizedResume.includes(normalizedEvidence)
}

const isSkillsOnlyEvidence = (evidence, sections) => {
    if (!evidence || !hasPhrase(sections.skills, evidence)) {
        return false
    }

    const nonSkillsContent = Object.entries(sections)
        .filter(([key]) => key !== "skills")
        .map(([, value]) => value)
        .join("\n")

    return !hasPhrase(nonSkillsContent, evidence)
}

const extractRequirements = async jobDescription => {
    const messages = [
        {
            role: "system",
            content: `You are an expert ATS job description analyzer for all industries and career fields.

Extract clear, atomic and independently assessable requirements from the supplied job description.

Rules:
1. Identify the actual job title and job domain.
2. Separate mandatory requirements from preferred qualifications.
3. Extract skills, tools, technologies, responsibilities, experience, education, business capabilities and domain knowledge only when stated or clearly required.
4. Each requirement must contain exactly one independently assessable skill or capability.
5. Split combined requirements into separate requirements.
6. Do not invent requirements.
7. Avoid generic qualities such as hardworking, passionate and dedicated.
8. Include experience and education requirements only when explicitly stated.
9. Do not duplicate requirements.
10. Keep names concise and specific.
11. Classify a qualification as preferred when it is not clearly mandatory.
12. Identify relevant requirements for technical, sales, marketing, finance, HR, operations, customer service, management, healthcare, education, design, legal and other professional roles.
13. Do not add programming requirements to non-technical roles unless explicitly required.
14. Do not add business requirements to technical roles unless relevant to the job description.
15. Do not treat every responsibility as a separate skill.
16. Preserve the employer's actual meaning.
17. Identify relevant industry knowledge and role-specific tools.
18. Return no more than 20 required and 15 preferred requirements.
19. If no preferred requirements are stated, return an empty array.
20. Use categories that accurately describe each requirement.

Return valid JSON only:
{
  "role": "job title",
  "jobDomain": "industry or domain",
  "requiredRequirements": [
    {
      "name": "requirement name",
      "importance": "high",
      "category": "technical"
    }
  ],
  "preferredRequirements": [
    {
      "name": "requirement name",
      "importance": "medium",
      "category": "technical"
    }
  ],
  "minimumYears": 0,
  "educationRequirement": "",
  "seniority": "entry level"
}

Categories: technical, soft_skill, experience, education, responsibility, business, tool, domain_knowledge.`
        },
        {
            role: "user",
            content: `Analyze this job description:\n\n${jobDescription}`
        }
    ]

    const parsed = parseAIJson(await askAi(messages))

    const cleanRequirements = items => {
        const seen = new Set()

        return safeArray(items)
            .map(item => ({
                name: String(
                    typeof item === "string" ? item : item?.name || ""
                ).trim(),
                importance: typeof item === "object" && item !== null
                    ? String(item.importance || "medium")
                    : "medium",
                category: typeof item === "object" && item !== null
                    ? String(item.category || "responsibility")
                    : "responsibility"
            }))
            .filter(item => {
                const key = normalize(item.name)

                if (!key || seen.has(key)) return false

                seen.add(key)
                return true
            })
    }

    const requiredRequirements = cleanRequirements(
        parsed.requiredRequirements
    )

    const requiredNames = new Set(
        requiredRequirements.map(item => normalize(item.name))
    )

    const preferredRequirements = cleanRequirements(
        parsed.preferredRequirements
    ).filter(item => !requiredNames.has(normalize(item.name)))

    return {
        role: String(parsed.role || "Target Role").trim(),
        jobDomain: String(parsed.jobDomain || "General").trim(),
        requiredRequirements: requiredRequirements.slice(0, 20),
        preferredRequirements: preferredRequirements.slice(0, 15),
        minimumYears: Math.max(0, Number(parsed.minimumYears) || 0),
        educationRequirement: String(parsed.educationRequirement || ""),
        seniority: String(parsed.seniority || "Not specified")
    }
}

const evaluateRequirements = async (
    requirements,
    resumeText,
    sections
) => {
    if (!requirements.length) return []

    const messages = [
        {
            role: "system",
            content: `You are a strict, evidence-based resume evaluator for every professional industry.

Evaluate each job requirement against the supplied resume.

Status definitions:
- matched: The resume clearly demonstrates the complete requirement with direct evidence.
- partial: The resume demonstrates related, transferable or incomplete capability, or mentions the skill without proving practical use.
- missing: The resume provides no relevant evidence.

Rules:
1. Use only information explicitly present in the resume.
2. Never infer a skill from a job title or unrelated project.
3. Do not mark loosely related skills as matched.
4. Evidence must be an exact continuous excerpt from the resume.
5. Evidence must directly support the requirement.
6. If evidence is insufficient, use an empty evidence string and mark missing.
7. A related technology is not automatically equivalent to a requested technology.
8. Do not assume production experience from an academic or personal project.
9. Do not assume a project has real users unless stated.
10. Return exactly one result for every requirement.
11. Never invent evidence.
12. Evaluate the actual job domain.
13. Evaluate technical and non-technical capabilities fairly.
14. Transferable skills may be partial when genuinely relevant.
15. A skill appearing only in a skills list should normally be partial, not matched.
16. Do not treat education as professional experience.
17. Do not treat a course as work experience.
18. Do not treat a responsibility as proven merely because a similar job title appears.
19. For sales, evaluate relevant sales, negotiation, lead generation, CRM and business development evidence when required.
20. For HR, evaluate recruitment, onboarding, employee relations and HR operations evidence when required.
21. For finance, evaluate accounting, financial analysis, reporting and relevant tools when required.
22. For marketing, evaluate campaigns, content, analytics, SEO and marketing tools when required.
23. For technical jobs, evaluate relevant programming, systems, tools and project evidence.
24. Do not penalize a candidate for skills unrelated to the target role.
25. Keep reasons concise and specific.

Return valid JSON only:
{
  "matches": [
    {
      "requirement": "requirement name",
      "status": "matched",
      "evidence": "exact excerpt from resume",
      "reason": "short explanation"
    }
  ]
}`
        },
        {
            role: "user",
            content: `JOB REQUIREMENTS:\n${JSON.stringify(requirements)}\n\nRESUME SECTIONS:\n${JSON.stringify(sections)}\n\nFULL RESUME:\n${resumeText}`
        }
    ]

    const parsed = parseAIJson(await askAi(messages))
    const aiMatches = safeArray(parsed.matches)

    return requirements.map(requirement => {
        const aiMatch = aiMatches.find(item =>
            normalize(item.requirement) === normalize(requirement.name)
        )

        if (!aiMatch) {
            return {
                ...requirement,
                status: "missing",
                evidence: "",
                reason: "No clear supporting evidence was identified."
            }
        }

        const evidence = String(aiMatch.evidence || "").trim()
        const evidenceIsValid = findEvidence(resumeText, evidence)
        const requestedStatus = String(aiMatch.status || "").toLowerCase()

        let status = evidenceIsValid &&
            ["matched", "partial"].includes(requestedStatus)
            ? requestedStatus
            : "missing"

        if (
            status === "matched" &&
            isSkillsOnlyEvidence(evidence, sections)
        ) {
            status = "partial"
        }

        return {
            ...requirement,
            status,
            evidence: evidenceIsValid ? evidence : "",
            reason: evidenceIsValid
                ? String(aiMatch.reason || "")
                : "No verifiable resume evidence was found."
        }
    })
}

const calculateMatchScore = matches => {
    if (!matches.length) return null

    const total = matches.reduce((score, item) => {
        if (item.status === "matched") return score + 1
        if (item.status === "partial") return score + 0.5
        return score
    }, 0)

    return Math.round((total / matches.length) * 100)
}

const getSections = resumeText => {
    const sections = {
        summary: [],
        skills: [],
        experience: [],
        projects: [],
        education: [],
        certifications: [],
        achievements: [],
        other: []
    }

    const headingGroups = {
        summary: [
            "summary", "professional summary", "profile",
            "career objective", "objective", "about me",
            "professional profile", "career summary"
        ],
        skills: [
            "skills", "technical skills", "core skills",
            "key skills", "technologies", "technical expertise",
            "key competencies", "areas of expertise",
            "core competencies", "skills and abilities"
        ],
        experience: [
            "experience", "work experience",
            "professional experience", "employment history",
            "internship", "internships", "work history",
            "professional background", "career experience"
        ],
        projects: [
            "projects", "personal projects", "academic projects",
            "key projects", "project experience", "selected projects",
            "portfolio", "case studies"
        ],
        education: [
            "education", "academic background",
            "academic qualifications", "qualifications",
            "educational background"
        ],
        certifications: [
            "certifications", "certificates", "licenses",
            "courses", "professional development", "training"
        ],
        achievements: [
            "achievements", "awards", "accomplishments",
            "publications", "extracurricular activities",
            "activities", "leadership", "volunteer experience",
            "volunteering", "honors", "interests"
        ]
    }

    const headingMap = new Map()

    for (const [section, names] of Object.entries(headingGroups)) {
        for (const name of names) {
            headingMap.set(normalize(name), section)
        }
    }

    let currentSection = "other"

    for (const rawLine of resumeText.split("\n")) {
        const line = rawLine.trim()
        if (!line) continue

        const heading = normalize(
            line
                .replace(/^[\d.\s•●▪◦‣\-|]+/, "")
                .replace(/[•●▪◦‣\-|:]+$/g, "")
        )

        const matchedSection = headingMap.get(heading)

        if (matchedSection) {
            currentSection = matchedSection
            continue
        }

        sections[currentSection].push(line)
    }

    return Object.fromEntries(
        Object.entries(sections).map(([key, value]) => [
            key,
            value.join("\n")
        ])
    )
}

const evaluateResumeContext = async (
    resumeText,
    jobDescription,
    sections,
    role,
    jobDomain
) => {
    const messages = [
        {
            role: "system",
            content: `You are an expert evidence-based resume evaluator for all professional industries.

Evaluate the resume against the supplied job description.

Give scores from 0 to 100 for:
- experienceMatch: relevance and quality of actual employment, internships, volunteering or other relevant experience
- projectRelevance: relevance of projects, portfolio work, case studies, campaigns, research or practical work
- educationMatch: relevance of education, qualifications and coursework to the target role and stated requirements

Score guide:
- 90-100: Strong, direct and substantial evidence.
- 75-89: Good evidence with some relevant gaps.
- 60-74: Moderate evidence with noticeable gaps.
- 40-59: Limited or indirect evidence.
- 0-39: Little or no relevant evidence.

Rules:
1. Do not give high scores merely because a section exists.
2. Evaluate relevance, quality and evidence.
3. Never invent experience, projects, degrees or achievements.
4. If a section has no relevant evidence, give a low score.
5. A student can have strong project relevance without professional experience.
6. Do not treat academic projects as professional employment.
7. Do not claim real users or production deployment unless explicitly stated.
8. Strengths must be supported by specific resume content.
9. Suggestions must be practical and concise.
10. Do not recommend adding skills already demonstrated.
11. Evaluate according to the actual job domain and role.
12. Do not penalize non-technical resumes for lacking programming skills.
13. Do not penalize technical resumes for lacking unrelated business skills.
14. Do not award high experience scores based only on academic education.
15. Do not award high project scores for unrelated projects.
16. Do not award high education scores solely because a degree exists.
17. Do not invent metrics, numbers or business impact.
18. Evaluate sales, HR, finance, marketing, operations, healthcare, education, design and other careers using their relevant domain evidence.
19. Return no more than 5 strengths and 5 suggestions.
20. If no relevant evidence exists, score accordingly.
- For every score, provide an exact continuous evidence excerpt from the resume.
- Evidence must directly support the score.
- Never give a high score merely because a section exists.
- If no relevant evidence exists, return an empty evidence string and score 0.
- Education score must reflect relevance to the target role and its stated education requirements.
- Experience score must reflect actual relevant work, internships or practical experience.
- Project score must reflect actual project relevance and demonstrated work.
- Never invent evidence.

Return valid JSON only:

{
  "experienceMatch": 0,
  "experienceEvidence": "",
  "experienceReason": "",
  "projectRelevance": 0,
  "projectEvidence": "",
  "projectReason": "",
  "educationMatch": 0,
  "educationEvidence": "",
  "educationReason": "",
  "strengths": [],
  "suggestions": [],
  "softSkills": []
}
`
        },
        {
            role: "user",
            content: `TARGET ROLE: ${role}\nJOB DOMAIN: ${jobDomain}\nJOB DESCRIPTION:\n${jobDescription}\n\nRESUME SECTIONS:\n${JSON.stringify(sections)}\n\nFULL RESUME:\n${resumeText}`
        }
    ]

    const parsed = parseAIJson(await askAi(messages))

    const experienceEvidence = String(
    parsed.experienceEvidence || ""
).trim()

const projectEvidence = String(
    parsed.projectEvidence || ""
).trim()

const educationEvidence = String(
    parsed.educationEvidence || ""
).trim()

return {
    experienceMatch: findEvidence(resumeText, experienceEvidence)
        ? safeScore(parsed.experienceMatch)
        : 0,

    projectRelevance: findEvidence(resumeText, projectEvidence)
        ? safeScore(parsed.projectRelevance)
        : 0,

    educationMatch: findEvidence(resumeText, educationEvidence)
        ? safeScore(parsed.educationMatch)
        : 0,

    experienceReason: String(parsed.experienceReason || ""),
    projectReason: String(parsed.projectReason || ""),
    educationReason: String(parsed.educationReason || ""),
    strengths: uniqueStrings(parsed.strengths, 5),
    suggestions: uniqueStrings(parsed.suggestions, 5),
    softSkills: uniqueStrings(parsed.softSkills, 8)
}
}


const extractResumeBullets = sections => {
    const source = [
        sections.experience,
        sections.projects,
        sections.achievements,
        sections.other
    ].filter(Boolean).join("\n")

    return [...new Set(
        source
            .split("\n")
            .map(line =>
                line.replace(/^[\s•●▪◦‣\-*]+/, "").trim()
            )
            .filter(line => {
                const words = line.split(/\s+/)

                if (words.length < 8 || words.length > 65) {
                    return false
                }

                if (/^(education|skills|experience|projects|certifications)$/i.test(line)) {
                    return false
                }

                return true
            })
    )].slice(0, 35)
}

const generateBulletSuggestions = async (
    resumeText,
    jobDescription,
    requirements,
    sections
) => {
    const bullets = extractResumeBullets(sections)

    if (!bullets.length) return []

    const messages = [
        {
            role: "system",
            content: `You are an expert professional resume editor.

Improve resume bullet points to make them clearer, stronger and more relevant to the target job.

STRICT RULES:
1. Original must exactly match one of the supplied resume bullets.
2. Preserve the original facts and meaning.
3. Never invent technologies, tools, responsibilities or achievements.
4. Never invent numbers, percentages, metrics or business impact.
5. Do not claim professional experience when the original describes an academic or personal project.
6. You may improve grammar, sentence structure, clarity and action verbs.
7. You may use relevant job description terminology only when the original bullet supports it.
8. Do not add unsupported skills simply because they appear in the job description.
9. Do not rewrite bullets that are already clear and effective.
10. Return a maximum of 3 genuinely useful improvements.
11. If no safe improvement exists, return an empty array.

Return valid JSON only:
{
  "bulletSuggestions": [
    {
      "original": "Exact original bullet",
      "improved": "Improved bullet",
      "targetRequirement": "Related job requirement",
      "reason": "Short explanation"
    }
  ]
}`
        },
        {
            role: "user",
            content: `JOB DESCRIPTION:
${jobDescription}

JOB REQUIREMENTS:
${JSON.stringify(requirements)}

EXISTING RESUME BULLETS:
${JSON.stringify(bullets)}`
        }
    ]

    const parsed = parseAIJson(await askAi(messages))
    const allowedBullets = new Set(bullets)

    const seen = new Set()

    return safeArray(parsed.bulletSuggestions)
        .filter(item => {
            if (
                typeof item?.original !== "string" ||
                typeof item?.improved !== "string"
            ) {
                return false
            }

            const original = item.original.trim()
            const improved = item.improved.trim()

            if (!allowedBullets.has(original)) return false

            if (
                !improved ||
                normalize(original) === normalize(improved) ||
                improved.split(/\s+/).length < 8 ||
                improved.length > 600
            ) {
                return false
            }

            const key = normalize(original)

            if (seen.has(key)) return false

            seen.add(key)

            return true
        })
        .map(item => ({
            original: item.original.trim(),
            improved: item.improved.trim(),
            targetRequirement: String(
                item.targetRequirement || ""
            ).trim(),
            reason: String(item.reason || "").trim()
        }))
        .slice(0, 3)
}


const getKeywordLists = (requiredMatches, preferredMatches) => {
    const getNames = (items, status) =>
        items
            .filter(item => item.status === status)
            .map(item => item.name)

    return {
        matchedKeywords: [
            ...getNames(requiredMatches, "matched"),
            ...getNames(preferredMatches, "matched")
        ],
        matchedRequiredKeywords: getNames(requiredMatches, "matched"),
        matchedPreferredKeywords: getNames(preferredMatches, "matched"),
        partialKeywords: [
            ...getNames(requiredMatches, "partial"),
            ...getNames(preferredMatches, "partial")
        ],
        partialRequiredKeywords: getNames(requiredMatches, "partial"),
        partialPreferredKeywords: getNames(preferredMatches, "partial"),
        missingRequiredKeywords: getNames(requiredMatches, "missing"),
        missingPreferredKeywords: getNames(preferredMatches, "missing")
    }
}

const createRecommendations = (
    requiredMatches,
    preferredMatches,
    contextSuggestions
) => {
    const suggestions = [...safeArray(contextSuggestions)]

    const cleanName = name =>
        String(name || "")
            .replace(/^(experience with|experience in|knowledge of|proficiency in|familiarity with|ability to|possessing|understanding of)\s+/i, "")
            .trim()

    for (const item of requiredMatches) {
        const name = cleanName(item.name)

        if (item.status === "missing") {
            suggestions.push(
                `If you have this experience, demonstrate your knowledge of ${name} through a relevant example or achievement.`
            )
        }

        if (item.status === "partial") {
            suggestions.push(
                `Strengthen the evidence for ${name} by describing a specific task, project or responsibility you handled.`
            )
        }
    }

    for (const item of preferredMatches) {
        const name = cleanName(item.name)

        if (item.status === "missing") {
            suggestions.push(
                `If applicable, highlight practical experience with ${name} and explain how you used it.`
            )
        }

        if (item.status === "partial") {
            suggestions.push(
                `Add a specific example demonstrating your practical experience with ${name}.`
            )
        }
    }

    return uniqueStrings(suggestions, 8)
}

const createSummary = ({
    scoreLabel,
    atsScore,
    role,
    requiredMatches,
    preferredMatches
}) => {
    const count = (items, status) =>
        items.filter(item => item.status === status).length

    const matchedRequired = count(requiredMatches, "matched")
    const partialRequired = count(requiredMatches, "partial")
    const missingRequired = count(requiredMatches, "missing")

    const matchedPreferred = count(preferredMatches, "matched")
    const partialPreferred = count(preferredMatches, "partial")
    const missingPreferred = count(preferredMatches, "missing")

    const article = scoreLabel.toLowerCase().startsWith("excellent")
        ? "an"
        : "a"

    let summary = `Your resume shows ${article} ${scoreLabel.toLowerCase()} for the ${role} role, with an estimated ATS match score of ${atsScore}%. `

    if (requiredMatches.length) {
        summary += `Among ${requiredMatches.length} required qualifications, ${matchedRequired} are matched, ${partialRequired} are partially matched, and ${missingRequired} are not demonstrated. `
    } else {
        summary += "No separate required qualifications were identified in the job description. "
    }

    if (preferredMatches.length) {
        summary += `Among ${preferredMatches.length} preferred qualifications, ${matchedPreferred} are matched, ${partialPreferred} are partially matched, and ${missingPreferred} are not demonstrated.`
    } else {
        summary += "No separate preferred qualifications were identified."
    }

    return summary
}


const getSectionScore = (sections, resumeText) => {
    let score = 0

    // Contact information
    if (/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(resumeText)) {
        score += 20
    }

    // Important resume sections
    if (sections.summary?.trim()) score += 10
    if (sections.skills?.trim()) score += 15
    if (sections.experience?.trim()) score += 20
    if (sections.projects?.trim()) score += 15
    if (sections.education?.trim()) score += 15

    // Additional sections
    if (
        sections.certifications?.trim() ||
        sections.achievements?.trim()
    ) {
        score += 5
    }

    return Math.min(score, 100)
}

export const analyseATS = async (req, res) => {
    let uploadedFilePath

    try {
        const file = req.file
        const jobDescription = String(
            req.body.jobDescription || ""
        ).trim()

        if (!file) {
            return res.status(400).json({
                message: "Please upload your resume"
            })
        }

        uploadedFilePath = file.path

        if (!jobDescription) {
            return res.status(400).json({
                message: "Please provide the job description"
            })
        }

        if (jobDescription.length < 50) {
            return res.status(400).json({
                message: "Please provide a more detailed job description"
            })
        }

        const resumeText = await extractResumeText(file)

        if (!resumeText || resumeText.length < 100) {
            return res.status(400).json({
                message: "Could not extract enough text from your resume. Please upload a readable PDF or DOCX file."
            })
        }

        const sections = getSections(resumeText)

        const extractedRequirements = await extractRequirements(
            jobDescription
        )

        const requiredRequirements =
            extractedRequirements.requiredRequirements

        const preferredRequirements =
            extractedRequirements.preferredRequirements

        const allRequirements = [
            ...requiredRequirements,
            ...preferredRequirements
        ]

        if (!allRequirements.length) {
            return res.status(422).json({
                message: "Could not identify job requirements. Please provide a clearer job description."
            })
        }

        const allMatches = await evaluateRequirements(
            allRequirements,
            resumeText,
            sections
        )

        const requiredMatches = allMatches.slice(
            0,
            requiredRequirements.length
        )

        const preferredMatches = allMatches.slice(
            requiredRequirements.length
        )

        const context = await evaluateResumeContext(
            resumeText,
            jobDescription,
            sections,
            extractedRequirements.role,
            extractedRequirements.jobDomain
        )

        const bulletSuggestions = await generateBulletSuggestions(
            resumeText,
            jobDescription,
            allRequirements,
            sections
        )

        const requiredScore = calculateMatchScore(requiredMatches)
        const preferredScore = calculateMatchScore(preferredMatches)

        const experienceScore = context.experienceMatch
        const projectScore = context.projectRelevance
        const educationScore = context.educationMatch

        const structureScore = getSectionScore(
            sections,
            resumeText
        )

        const hasRequiredSkills = requiredMatches.length > 0
        const hasPreferredSkills = preferredMatches.length > 0

        const weights = {
            requiredSkills: hasRequiredSkills ? 65 : 0,
            preferredSkills: hasPreferredSkills ? 15 : 0,
            experienceMatch: 10,
            projectRelevance: 5,
            educationMatch: 5
        }

        const activeWeight = Object.values(weights).reduce(
            (total, weight) => total + weight,
            0
        )

        const weightedScore =
            (requiredScore ?? 0) * weights.requiredSkills +
            (preferredScore ?? 0) * weights.preferredSkills +
            experienceScore * weights.experienceMatch +
            projectScore * weights.projectRelevance +
            educationScore * weights.educationMatch

        const atsScore = activeWeight
            ? Math.round(weightedScore / activeWeight)
            : 0

        const scoreLabel =
            atsScore >= 80
                ? "Excellent Match"
                : atsScore >= 65
                    ? "Good Match"
                    : atsScore >= 45
                        ? "Moderate Match"
                        : "Needs Improvement"

        const keywordLists = getKeywordLists(
            requiredMatches,
            preferredMatches
        )

        const count = (items, status) =>
            items.filter(item => item.status === status).length

        const matchedRequiredCount = count(requiredMatches, "matched")
        const partialRequiredCount = count(requiredMatches, "partial")
        const missingRequiredCount = count(requiredMatches, "missing")

        const matchedPreferredCount = count(preferredMatches, "matched")
        const partialPreferredCount = count(preferredMatches, "partial")
        const missingPreferredCount = count(preferredMatches, "missing")

        const strengths = uniqueStrings(context.strengths, 5)

        const suggestions = createRecommendations(
            requiredMatches,
            preferredMatches,
            context.suggestions
        )

        const requirements = {
            required: requiredMatches,
            preferred: preferredMatches,
            minimumYears: extractedRequirements.minimumYears,
            educationRequirement: extractedRequirements.educationRequirement
        }

        const wordCount = resumeText.split(/\s+/).filter(Boolean).length

        const report = {
            atsScore,
            scoreLabel,
            role: extractedRequirements.role,
            hasPreferredSkills,

            resumeMetadata: {
                fileName: file.originalname,
                fileType: path.extname(file.originalname || "").toLowerCase(),
                wordCount,
                characterCount: resumeText.length
            },

            scoreBreakdown: {
                requiredSkills: requiredScore ?? 0,
                preferredSkills: hasPreferredSkills ? preferredScore : null,
                experienceMatch: experienceScore,
                projectRelevance: projectScore,
                educationMatch: educationScore,
                resumeReadability: structureScore,
                experience: experienceScore,
                projects: projectScore,
                education: educationScore,
                readability: structureScore
            },

            scoringInfo: {
                weights,
                formula: "Required skills 65%, preferred skills 15%, experience 10%, project relevance 5%, education 5%. Weights for requirement categories absent from the job description are excluded and remaining weights are normalized.",
                partialMatchValue: 0.5,
                note: "The ATS score is an AI-assisted estimate based on the supplied resume and job description. Resume structure is evaluated separately and is not included in the weighted match score."
            },

            contentAnalysis: {
                wordCount,
                characterCount: resumeText.length,
                readabilityScore: structureScore,
                structureScore
            },

            sectionAnalysis: Object.fromEntries(
                Object.entries(sections).map(([key, value]) => [
                    key,
                    {
                        present: Boolean(value.trim()),
                        content: value
                    }
                ])
            ),

            atsEssentials: {
                contactInformation: /[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(resumeText),
                skillsSection: Boolean(sections.skills.trim()),
                experienceSection: Boolean(sections.experience.trim()),
                educationSection: Boolean(sections.education.trim()),
                projectsSection: Boolean(sections.projects.trim())
            },

            requirements,

            requirementSummary: {
                required: {
                    total: requiredMatches.length,
                    matched: matchedRequiredCount,
                    partial: partialRequiredCount,
                    missing: missingRequiredCount
                },
                preferred: {
                    total: preferredMatches.length,
                    matched: matchedPreferredCount,
                    partial: partialPreferredCount,
                    missing: missingPreferredCount
                },
                total: allMatches.length,
                matched: matchedRequiredCount + matchedPreferredCount,
                partial: partialRequiredCount + partialPreferredCount,
                missing: missingRequiredCount + missingPreferredCount
            },

            softSkills: context.softSkills,

            hrRedFlags: [],

            seniority: extractedRequirements.seniority,

            tailoring: {
                role: extractedRequirements.role,
                minimumYears: extractedRequirements.minimumYears,
                educationRequirement: extractedRequirements.educationRequirement
            },

            ...keywordLists,

            strengths,

            suggestions,

            bulletSuggestions,

            resumeImprovements: bulletSuggestions,

            summary: createSummary({
                scoreLabel,
                atsScore,
                role: extractedRequirements.role,
                requiredMatches,
                preferredMatches
            }),

            disclaimer: "This is an AI-assisted estimate, not the score produced by a specific company's ATS software. Actual screening systems may use different criteria."
        }

        return res.status(200).json(report)
    } catch (error) {
        console.error("ATS Analysis Error:", error)

        return res.status(500).json({
             message: "Unable to analyze your resume right now. Please try again."
        })
    } finally {
        if (uploadedFilePath) {
            try {
                await fs.unlink(uploadedFilePath)
            } catch (error) {
                if (error.code !== "ENOENT") {
                    console.error("Resume cleanup error:", error.message)
                }
            }
        }
    }
}
