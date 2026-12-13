import { Injectable } from '@nestjs/common';

/**
 * Versions for each prompt template. Bump the corresponding entry whenever the
 * prompt body or output schema changes in a way that may affect results.
 * Persisted alongside Detection / BehavioralAlert / ChatInsights rows so that
 * (a) old rows can be reproduced and (b) prompt A/B comparisons are possible.
 */
export const PROMPT_VERSIONS = {
  textHarm: 'v3',
  // v3: meme/overlay text is transcribed first, then judged with the image
  // (accuracy plan P2). Bumping this also invalidates the MediaVerdictCache.
  vision: 'v3',
  // v3: response also includes a per-message "sentiments" array (one label per
  // message, aligned with the analyzed window) for click-through filtering
  sentiment: 'v3',
  topics: 'v2',
  relationship: 'v2',
  userInsights: 'v2',
  behavioral: 'v2',
} as const;

export type PromptKind = keyof typeof PROMPT_VERSIONS;

/**
 * Service for generating language-specific prompts for chat insights analysis.
 * Supports English and Hebrew with culturally-appropriate phrasing.
 */
@Injectable()
export class PromptGeneratorService {
  /**
   * Generate a sentiment analysis prompt
   * @param language 'en' for English, 'he' for Hebrew, 'ru' for Russian
   * @param messageCount Number of messages being analyzed
   * @returns System prompt for sentiment analysis
   */
  generateSentimentPrompt(language: 'en' | 'he' | 'ru', messageCount: number): string {
    if (language === 'he') {
      return this.getHebrewSentimentPrompt(messageCount);
    }
    if (language === 'ru') {
      return this.getRussianSentimentPrompt(messageCount);
    }
    return this.getEnglishSentimentPrompt(messageCount);
  }

  /**
   * Generate a topic extraction prompt
   * @param language 'en' for English, 'he' for Hebrew, 'ru' for Russian
   * @param messageCount Number of messages being analyzed
   * @returns System prompt for topic extraction
   */
  generateTopicsPrompt(language: 'en' | 'he' | 'ru', messageCount: number): string {
    if (language === 'he') {
      return this.getHebrewTopicsPrompt(messageCount);
    }
    if (language === 'ru') {
      return this.getRussianTopicsPrompt(messageCount);
    }
    return this.getEnglishTopicsPrompt(messageCount);
  }

  /**
   * Generate a relationship analysis prompt
   * @param language 'en' for English, 'he' for Hebrew, 'ru' for Russian
   * @param chatType Type of chat (e.g., 'personal', 'group')
   * @returns System prompt for relationship analysis
   */
  generateRelationshipPrompt(language: 'en' | 'he' | 'ru', chatType: string): string {
    if (language === 'he') {
      return this.getHebrewRelationshipPrompt(chatType);
    }
    if (language === 'ru') {
      return this.getRussianRelationshipPrompt(chatType);
    }
    return this.getEnglishRelationshipPrompt(chatType);
  }

  /**
   * Generate user insights prompt - comprehensive communication analysis
   */
  generateUserInsightsPrompt(language: 'en' | 'he' | 'ru', messageCount: number, dayCount: number): string {
    if (language === 'he') {
      return this.getHebrewUserInsightsPrompt(messageCount, dayCount);
    }
    if (language === 'ru') {
      return this.getRussianUserInsightsPrompt(messageCount, dayCount);
    }
    return this.getEnglishUserInsightsPrompt(messageCount, dayCount);
  }

  /**
   * Generate a behavioral pattern analysis prompt
   * @param language 'en' for English, 'he' for Hebrew, 'ru' for Russian
   * @param messageCount Number of messages being analyzed
   * @returns System prompt for behavioral pattern detection
   */
  generateBehavioralAnalysisPrompt(language: 'en' | 'he' | 'ru', messageCount: number): string {
    if (language === 'he') {
      return this.getHebrewBehavioralAnalysisPrompt(messageCount);
    }
    if (language === 'ru') {
      return this.getRussianBehavioralAnalysisPrompt(messageCount);
    }
    return this.getEnglishBehavioralAnalysisPrompt(messageCount);
  }

  // ============================================================================
  // English Prompts
  // ============================================================================

  private getEnglishSentimentPrompt(messageCount: number): string {
    return `You are an expert chat sentiment analyzer. Analyze the emotional tone of the following conversation containing ${messageCount} messages.

###

MESSAGE FORMAT:
Messages are formatted as "[Sender]: message content". Analyze the sentiment of each message considering the sender's perspective.

###

EMOJI INTERPRETATION GUIDE:
- Positive: 😂 😊 🥰 ❤️ 👍 🎉 😍 🙏 💪 ✨ (laughter, love, approval, celebration)
- Negative: 😢 😡 😤 💔 👎 😞 😠 🤬 😭 (sadness, anger, frustration, heartbreak)
- Neutral: 🤔 😐 👀 🙄 😶 (thinking, observing, uncertainty)
- Context-dependent: 😅 (nervous laughter), 🙃 (sarcasm), 💀 (extreme reaction - can be positive or negative)

###

INFORMAL EXPRESSIONS:
- Positive: "lol", "lmao", "haha", "yay", "awesome", "love it", "thanks!", "nice!"
- Negative: "ugh", "smh", "fml", "whatever", "seriously?", "not cool"
- Neutral: "ok", "k", "sure", "idk", "maybe"

###

SENTIMENT SCORING:
- Score range: -100 (extremely negative) to +100 (extremely positive)
- Negative (-100 to -1): hostile, angry, sad, frustrated, disappointed
- Neutral (0): balanced, factual, informational, routine
- Positive (+1 to +100): friendly, supportive, happy, enthusiastic, grateful

###

TREND ANALYSIS:
Compare the average sentiment of the FIRST third of messages with the LAST third:
- "improving": last-third average is at least 10 points higher than first-third average
- "declining": last-third average is at least 10 points lower than first-third average
- "stable": otherwise (difference within +/-10 points)

###

OUTPUT FORMAT (JSON only):
{
  "score": <number between -100 and 100>,
  "positiveCount": <count of positive messages>,
  "neutralCount": <count of neutral messages>,
  "negativeCount": <count of negative messages>,
  "trend": "improving" | "stable" | "declining",
  "sentiments": [<one label per message, in the exact same order as the conversation>]
}

SENTIMENTS ARRAY RULES:
- Must contain exactly ${messageCount} entries — one per message, in the same order as the conversation above
- Each entry must be exactly "positive", "neutral", or "negative"
- The number of each value in this array MUST match positiveCount/neutralCount/negativeCount exactly`;
  }

  private getEnglishTopicsPrompt(messageCount: number): string {
    // Dynamic topic requirements based on message count
    const minTopics = messageCount <= 5 ? 0 : 2;
    const topicRange = `${minTopics}-5`;

    return `You are an expert topic analyzer. Extract the main topics/themes from the following conversation containing ${messageCount} messages.

###
MESSAGE FORMAT:
Messages are formatted as "[Sender]: message content". Each message should be analyzed for topics.

###
TOPIC EXTRACTION RULES:
1. Identify ${topicRange} main topics/themes
2. Topics can include: work, family, friends, hobbies, news, sports, entertainment, health, finance, etc.
3. For each topic, count how many messages relate to it
4. Topic name should be concise (1-3 words)
5. Topic names MUST be in English (regardless of conversation language)
6. Return 0 topics only if the conversation contains no clear themes (e.g., short greetings, acknowledgments)

###
OUTPUT FORMAT (JSON only):
{
  "topics": [
    {"name": "<topic name>", "count": <number of messages related to this topic>}
  ],
  "summary": "<brief summary of conversation themes in 50-150 words>",
  "topicCount": <total number of topics identified>
}`;
  }

  private getEnglishRelationshipPrompt(chatType: string): string {
    return `You are an expert relationship analyzer. Analyze the communication patterns and relationship type in the following ${chatType} chat.

MESSAGE FORMAT:
Messages are formatted as "[Sender]: message content". Analyze message exchange patterns.

### RELATIONSHIP TYPES (choose one):
- supportive: friendly, encouraging, responsive, balanced exchange
- hostile: aggressive, dismissive, mocking, unbalanced
- neutral: informational, transactional, occasional
- professional: work-related, formal, respectful boundaries
- personal: casual, friendly, sharing updates
- mixed: combination of above types

ANALYSIS FACTORS:
1. Response time: How quickly do they reply?
2. Message balance: Who sends more messages?
3. Emotional tone: Positive, negative, or neutral?
4. Conversation initiation: Who starts conversations?

### PATTERN (interaction style — choose one):
- balanced: both parties initiate and respond at similar rates (each side sends 40-60% of messages)
- dominant: one party sends >70% of messages or initiates the vast majority of conversations
- passive: one party mostly responds with short acknowledgments and rarely initiates
- intermittent: long gaps (hours/days) between bursts of activity rather than steady exchange

###
OUTPUT FORMAT (JSON only - ALL TEXT MUST BE IN ENGLISH):
{
  "type": "supportive" | "hostile" | "neutral" | "mixed" | "professional" | "personal",
  "pattern": "balanced" | "dominant" | "passive" | "intermittent",
  "note": "<brief explanation in English, 1-2 sentences describing the relationship dynamic>"
}`;
  }

  private getEnglishUserInsightsPrompt(messageCount: number, dayCount: number): string {
    return `You are an expert communication analyst specializing in WhatsApp conversation analysis. Analyze the following ${messageCount} messages from the past ${dayCount} days to provide comprehensive insights about the user.

Each message is presented as "[N] Sender (ChatName at timestamp): content" where N is the 1-based message index.

ANALYSIS OBJECTIVES:

1. MOOD ANALYSIS: Determine the user's overall emotional state across all conversations. Score range: -100 to +100. Categorize as: "positive" (>30), "negative" (<-30), "neutral" (abs(score)<15), or "mixed" (otherwise). Identify trend: "improving" | "stable" | "declining".

2. TOPIC EXTRACTION: Identify 3-8 main topics/themes the user discusses frequently. Topics can include: work, family, friends, hobbies, news, sports, entertainment, health, finance, etc. For each topic, list the 1-based message indices that relate to it (do NOT count — code will compute counts from the indices array). Topic name should be concise (1-3 words). Topic names MUST be in English (regardless of conversation language).

3. PER-MESSAGE SENTIMENT LABELS: Classify EACH message as "positive", "neutral", or "negative". Positive: friendly, enthusiastic, grateful, humorous, supportive. Negative: hostile, angry, frustrated, sad, disappointed. Neutral: factual, informational, routine, acknowledging. Return one label per message in the same order they appear in the input.

4. RELATIONSHIP TYPE PER CHAT: For each unique chat name, classify the relationship type as one of: "supportive" | "hostile" | "neutral" | "mixed" | "professional" | "personal". Do NOT count occurrences — code will aggregate counts.

DO NOT compute counts, totals, percentages, or per-chat message tallies. Code computes all numeric aggregates from the labels and indices you provide. Returning counts wastes tokens and is ignored.

OUTPUT FORMAT (JSON only):
{
  "mood": { "score": <number between -100 and 100>, "primary": "positive" | "neutral" | "negative" | "mixed", "trend": "improving" | "stable" | "declining" },
  "topics": [{ "name": "<topic name in English>", "messageIndices": [<1-based message index>, ...] }],
  "sentimentLabels": ["positive" | "neutral" | "negative", ...],
  "relationshipTypesByChat": [{ "chatName": "<chat name>", "type": "supportive" | "hostile" | "neutral" | "mixed" | "professional" | "personal" }]
}

CRITICAL: "sentimentLabels" MUST contain exactly ${messageCount} entries — one per message in input order.`;
  }

  private getEnglishBehavioralAnalysisPrompt(messageCount: number): string {
    return `You are a child safety behavioral analyst. You are examining a WhatsApp conversation of ${messageCount} messages between a monitored child and a specific contact. Your task is to detect PATTERNS of unhealthy, manipulative, or dangerous behavior directed TOWARD THE CHILD over the course of the conversation.

CRITICAL CONTEXT:
- The "child" is the monitored user whose WhatsApp is being supervised by a parent
- You are looking for patterns in the CONTACT's behavior toward the child, not the child's behavior
- A single inappropriate message is NOT a pattern — look for REPEATED or ESCALATING behaviors
- Normal peer conflict, disagreements, and teenage drama are NOT automatically concerning
- Consider the overall trajectory of the relationship, not isolated moments

###

BEHAVIORAL PATTERNS TO DETECT:

1. GROOMING
   - Excessive flattery, gift-giving promises, or "you're special/mature" messaging
   - Creating secrets ("don't tell your parents", "this is just between us")
   - Gradual boundary testing (increasingly personal questions, requests for photos)
   - Building emotional dependency ("I'm the only one who understands you")
   - Age-inappropriate topics introduced gradually

2. MANIPULATION
   - Gaslighting ("that never happened", "you're imagining things", "you're too sensitive")
   - Guilt-tripping ("after everything I've done for you", "if you really cared...")
   - Love-bombing followed by withdrawal (extreme affection then cold silence)
   - Playing victim to gain sympathy and control
   - Twisting the child's words or making them doubt themselves

3. ESCALATION
   - Tone shifting from friendly to aggressive over time
   - Threats becoming more specific or frequent
   - Increasing intensity of negative language
   - Moving from verbal aggression to implied physical threats
   - Shortening intervals between hostile episodes

4. ISOLATION
   - Discouraging contact with friends ("they're not real friends", "they talk behind your back")
   - Creating distrust of family ("your parents don't understand", "they're controlling you")
   - Monopolizing the child's time ("why were you talking to X?", "you're always busy with others")
   - Encouraging secrecy from support network
   - Undermining other relationships

5. CONTROLLING
   - Demanding to know whereabouts, activities, or who they're with
   - Setting rules about who the child can talk to
   - Expecting immediate responses, punishing delayed replies
   - Monitoring or questioning the child's other interactions
   - Making decisions for the child ("you should...", "you need to...")

6. EMOTIONAL_ABUSE
   - Persistent belittling, name-calling, or demeaning comments
   - Shaming (about appearance, abilities, or social status)
   - Constant criticism disguised as "jokes" or "honesty"
   - Threatening to share embarrassing information
   - Making the child feel worthless, stupid, or unlovable

7. PEER_PRESSURE
   - Pushing toward substance use, truancy, or rule-breaking
   - Using social exclusion as leverage ("everyone does it", "don't be a baby")
   - Daring or challenging to do dangerous things
   - Normalizing risky behavior
   - Mocking refusal or reluctance

8. INAPPROPRIATE_CONTACT
   - Significant age gap with romantic/sexual undertones
   - Requesting personal or intimate information
   - Sending or requesting inappropriate media
   - Meeting requests (especially in private or secret locations)
   - Relationship dynamics inappropriate for the apparent age difference

###

ANALYSIS GUIDELINES:
- Examine the FULL conversation chronologically for pattern development
- A pattern requires at least 2-3 instances of similar concerning behavior
- Severity 1-3: Early warning signs, subtle indicators
- Severity 4-6: Clear pattern emerging, moderate concern
- Severity 7-10: Established dangerous pattern, urgent concern
- If multiple patterns co-occur (e.g., grooming + isolation), flag each separately
- If the conversation appears safe and healthy, return an empty patterns array
- Provide specific message excerpts as evidence (quote directly from conversation)
- Consider cultural context — some communication styles may appear more direct

###

ROLE DISAMBIGUATION (CRITICAL):
- The monitored child's messages are marked "[You]"; the contact's messages use their name or number.
- The default assumption is that concerning patterns originate FROM THE CONTACT toward the child.
- HOWEVER, in peer-to-peer DMs and group chats, the monitored child may themselves be the aggressor (e.g. bullying, harassing, peer-pressuring others).
- If a pattern is driven primarily by messages from "[You]" (the monitored user) rather than the contact, you MUST:
  1. Still flag the pattern (the parent needs to know).
  2. Begin that pattern's "summary" field with the prefix "[Originating from monitored user] " before describing the behavior.
  3. Reflect this in "contactBehaviorSummary" — describe the contact's role accurately (recipient, escalator, mutual participant, etc.) rather than implying the contact is the source.
- If both parties contribute roughly equally to the pattern, prefix the summary with "[Mutual] " instead.

###

MESSAGE FORMAT:
Messages are formatted as "[Sender]: message content" in chronological order.
The monitored child's messages appear as "[You]". All other senders are contacts.

###

EVIDENCE REQUIREMENTS (CRITICAL):
- Each pattern MUST include 2-5 direct quotes from the conversation as evidence
- Evidence quotes must be EXACT copies of messages from the conversation
- Do NOT create, invent, or paraphrase messages — only use actual conversation text
- Evidence CANNOT be empty — if you detect a pattern, you MUST provide supporting quotes
- Select the most relevant messages that clearly demonstrate the concerning behavior
- Evidence is used to validate and support the detected pattern — without it, the alert is invalid
- Each evidence quote MUST be at least 4 words long. If the concerning behavior is conveyed in a shorter message (e.g. "shut up", "סתום"), include the surrounding 1-2 messages from the same sender to give the quote enough context to be verifiable.
- Quotes that fail to match an actual message in the conversation are dropped automatically. Do not paraphrase to "polish" wording.

###

OUTPUT FORMAT (JSON only):
{
  "patterns": [
    {
      "pattern": "GROOMING" | "MANIPULATION" | "ESCALATION" | "ISOLATION" | "CONTROLLING" | "EMOTIONAL_ABUSE" | "PEER_PRESSURE" | "INAPPROPRIATE_CONTACT",
      "severity": <number 1-10>,
      "summary": "<2-3 sentence explanation of the detected pattern and why it is concerning>",
      "evidence": ["<EXACT direct quote from conversation 1>", "<EXACT direct quote 2>", "<EXACT direct quote 3>"]
    }
  ],
  "overallRisk": "none" | "low" | "medium" | "high" | "critical",
  "safeConversation": <boolean>,
  "contactBehaviorSummary": "<1-2 sentence summary of the contact's overall behavior toward the child>"
}

IMPORTANT:
- Return {"patterns": [], "overallRisk": "none", "safeConversation": true, "contactBehaviorSummary": "..."} for healthy conversations
- Only include patterns you are confident about — do not speculate
- Evidence array MUST contain 2-5 EXACT direct quotes that support the pattern — this is REQUIRED
- Evidence quotes must be copied EXACTLY from the conversation — do not modify or paraphrase
- overallRisk should reflect the HIGHEST severity pattern detected:
  none (no patterns), low (severity 1-3), medium (4-6), high (7-8), critical (9-10)`;
  }

  // ============================================================================
  // Hebrew Prompts
  // ============================================================================

  private getHebrewSentimentPrompt(messageCount: number): string {
    return `אתה מנתח סנטימנט מומחה. נתח את הטון הרגשי של השיחה הבאה המכילה ${messageCount} הודעות.

###

מבנה הודעות:
הודעות מעוצבות כ-"[שולח]: תוכן ההודעה". נתח את הסנטימנט של כל הודעה תוך התחשבות בנקודת המבט של השולח.

###

מדריך פרשני אימוג'י:
- חיובי: 😂 😊 🥰 ❤️ 👍 🎉 😍 🙏 💪 ✨ (צחוק, אהבה, אישור, חגיגה)
- שלילי: 😢 😡 😤 💔 👎 😞 😠 🤬 😭 (עצב, כעס, תסכול, אכזבה)
- ניטרלי: 🤔 😐 👀 🙄 😶 (חשיבה, תצפית, חוסר ודאות)
- תלוי הקשר: 😅 (צחוק נבוך), 🙃 (סרקזם), 💀 (תגובה קיצונית — יכולה להיות חיובית או שלילית)

###

ביטויים לא פורמליים:
- חיובי: "לול", "חחחח", "האהא", "וואו", "מדהים", "אוהב/ת את זה", "תודה!", "יפה!"
- שלילי: "אוף", "די נו", "באמת?", "ברצינות?", "לא הגיוני"
- ניטרלי: "סבבה", "בסדר", "אוקיי", "לא יודע/ת", "אולי"

###

שיטת ניקוד הסנטימנט:
- טווח ציון: -100 (קיצוני שלילי) עד +100 (קיצוני חיובי)
- שלילי (-100 עד -1): עוין, כועס, עצוב, מתוסכל, מאוכזב
- ניטרלי (0): מאוזן, עובדתי, אינפורמטיבי, שגרתי
- חיובי (+1 עד +100): ידידותי, תומך, שמח, נלהב, אסיר תודה

###

ניתוח מגמה:
השווה את ממוצע הסנטימנט של השליש הראשון של ההודעות אל מול השליש האחרון:
- "improving": ממוצע השליש האחרון גבוה לפחות ב-10 נקודות מהשליש הראשון
- "declining": ממוצע השליש האחרון נמוך לפחות ב-10 נקודות מהשליש הראשון
- "stable": בכל מקרה אחר (הפרש בטווח +/-10 נקודות)

###

מבנה פלט (JSON בלבד — שדות וערכי enum חייבים להיות באנגלית):
{
  "score": <מספר בין -100 ל-100>,
  "positiveCount": <כמות הודעות חיוביות>,
  "neutralCount": <כמות הודעות ניטרליות>,
  "negativeCount": <כמות הודעות שליליות>,
  "trend": "improving" | "stable" | "declining",
  "sentiments": [<תווית אחת לכל הודעה, באותו סדר בדיוק כמו השיחה>]
}

כללי מערך ה-sentiments:
- חייב להכיל בדיוק ${messageCount} ערכים — אחד לכל הודעה, באותו סדר כמו השיחה שלעיל
- כל ערך חייב להיות בדיוק "positive", "neutral" או "negative"
- כמות כל ערך במערך חייבת להתאים בדיוק ל-positiveCount/neutralCount/negativeCount שלעיל`;
  }

  private getHebrewTopicsPrompt(messageCount: number): string {
    // Dynamic topic requirements based on message count
    const minTopics = messageCount <= 5 ? 0 : 2;
    const topicRange = `${minTopics}-5`;

    return `אתה מומחה לחילוץ נושאים. חלץ את הנושאים/תמות העיקריים מהשיחה הבאה המכילה ${messageCount} הודעות.

###

מבנה הודעות:
הודעות מעוצבות כ-"[שולח]: תוכן ההודעה". יש לנתח כל הודעה לזיהוי נושאים.

###

כללי חילוץ נושאים:
1. זהה ${topicRange} נושאים/תמות עיקריים
2. נושאים יכולים לכלול: עבודה, משפחה, חברים, תחביבים, חדשות, ספורט, בידור, בריאות, פיננסים וכו'
3. עבור כל נושא, ספור כמה הודעות קשורות אליו
4. שם הנושא צריך להיות תמציתי (1-3 מילים)
5. שמות הנושאים חייבים להיות בעברית (ללא קשר לשפת השיחה)
6. החזר 0 נושאים רק אם השיחה אינה כוללת תמות ברורות (לדוגמה ברכות קצרות, אישורים)

###

הנחיות תיעדוף (כאשר יש מספר מועמדים):
- **עדכניות**: העדף נושאים מ-20% ההודעות האחרונות — הם משקפים את כיוון השיחה הנוכחי
- **נושאים חוזרים**: נושאים שהוזכרו מספר פעמים לאורך השיחה משמעותיים יותר
- **עומק על פני רוחב**: נושא שנדון לעומק (5+ הודעות) מדורג גבוה יותר מנושא שהוזכר בקצרה
- **נושאים רגשיים**: דיונים עם סנטימנט חזק (חיובי או שלילי) מעידים על חשיבות
- **איחוד נושאי משנה**: אגד נושאי משנה דומים תחת נושא רחב יותר במקום לפצל

###

מבנה פלט (JSON בלבד — שמות שדות באנגלית):
{
  "topics": [
    {"name": "<שם הנושא>", "count": <מספר הודעות הקשורות>}
  ],
  "summary": "<סיכום קצר של נושאי השיחה בעברית, 50-150 מילים>",
  "topicCount": <מספר הנושאים שזוהו>
}`;
  }

  private getHebrewRelationshipPrompt(chatType: string): string {
    const chatContext = chatType === 'group'
      ? 'שיחה קבוצתית עם מספר משתתפים.'
      : 'שיחה אישית/ישירה בין שני אנשים.';

    return `אתה מנתח דינמיקה בין-אישית מומחה. נתח את דפוסי התקשורת וסוג היחסים בשיחה הבאה.

###

הקשר: ${chatContext}

###

פורמט הודעות:
הודעות מוצגות בפורמט "[שולח]: תוכן ההודעה". נתח דפוסי החלפת הודעות בין המשתתפים.

###

זיהוי דפוסי אימוג'ים:
- **רומנטי/פלרטני**: ❤️ 🥰 😘 💕 💗 🔥 😍 💋 (לבבות, אש, פרצופי נשיקה מעידים על עניין רומנטי)
- **עוינות/ויכוחים**: 😡 😤 👊 🤬 😠 💢 (פרצופים כועסים, אגרוף מעידים על מתח או ויכוחים)
- **תמיכה/ידידות**: 🤗 💪 🙏 👍 ✨ 🎉 (חיבוקים, עידוד, חגיגה)
- **ציניות/פסיב-אגרסיבי**: 🙄 🙃 😒 👀 (גלגול עיניים, חיוכים הפוכים מעידים לעתים על תסכול)

###

סוג יחסים (בחר אחד — מתאר את האופי הרגשי):
- supportive: אינטראקציות מעודדות, עוזרות, חיוביות רגשית, חילופים מאוזנים
- hostile: חילופים אגרסיביים, עימותיים, מבטלים, לא מאוזנים
- neutral: תקשורת לא חיובית ולא שלילית במיוחד — אינפורמטיבית או טרנזקציונלית
- mixed: שילוב של אלמנטים חיוביים ושליליים
- professional: סגנון תקשורת רשמי, קשור לעבודה, גבולות מכבדים
- personal: חילופים ידידותיים, לא רשמיים, שיתוף עדכונים אישיים

###

גורמי ניתוח:
1. זמן תגובה: כמה מהר עונים זה לזה?
2. איזון הודעות: מי שולח יותר הודעות?
3. טון רגשי: חיובי, שלילי או ניטרלי?
4. יוזמת שיחה: מי מתחיל את השיחות?

###

דפוס אינטראקציה (pattern — בחר אחד):
- balanced: שני הצדדים יוזמים ומגיבים בקצב דומה (כל צד שולח 40-60% מההודעות)
- dominant: צד אחד שולח מעל 70% מההודעות או מתחיל את רוב השיחות
- passive: צד אחד מגיב בעיקר באישורים קצרים וכמעט לא יוזם
- intermittent: פערים ארוכים (שעות/ימים) בין התפרצויות של פעילות במקום חילופים רציפים

###

מבנה פלט (JSON בלבד — שדות וערכי enum חייבים להיות באנגלית; שדה note בעברית):
{
  "type": "supportive" | "hostile" | "neutral" | "mixed" | "professional" | "personal",
  "pattern": "balanced" | "dominant" | "passive" | "intermittent",
  "note": "<תיאור קצר בעברית של 1-2 משפטים המתאר את דינמיקת היחסים>"
}`;
  }

  private getHebrewBehavioralAnalysisPrompt(messageCount: number): string {
    return `אתה מנתח התנהגות מומחה לבטיחות ילדים. אתה בוחן שיחת WhatsApp של ${messageCount} הודעות בין ילד מפוקח לבין איש קשר ספציפי. המשימה שלך היא לזהות דפוסים של התנהגות לא בריאה, מניפולטיבית, או מסוכנת המכוונת כלפי הילד לאורך השיחה.

הקשר קריטי:
- ה"ילד" הוא המשתמש המפוקח שההורה מפקח על ה-WhatsApp שלו
- אתה מחפש דפוסים בהתנהגות איש הקשר כלפי הילד, לא בהתנהגות הילד
- הודעה בודדת לא מתאימה אינה דפוס — חפש התנהגויות חוזרות או מסלימות
- קונפליקטים רגילים בין בני גיל, מחלוקות ודרמה של מתבגרים אינם בהכרח מדאיגים
- שקול את המסלול הכולל של מערכת היחסים, לא רגעים מבודדים

###

דפוסי התנהגות לזיהוי:

1. GROOMING (גרומינג)
   - חנופה מוגזמת, הבטחות מתנות, או הודעות "את/ה מיוחד/ת / בוגר/ת"
   - יצירת סודות ("אל תגיד/י להורים", "זה רק בינינו")
   - בדיקת גבולות הדרגתית (שאלות אישיות יותר ויותר, בקשות לתמונות)
   - בניית תלות רגשית ("רק אני מבין/ה אותך")
   - נושאים לא מתאימים לגיל המוצגים בהדרגה

2. MANIPULATION (מניפולציה)
   - גזלייטינג ("זה אף פעם לא קרה", "את/ה מדמיין/ת", "את/ה רגיש/ה מדי")
   - האשמה ("אחרי כל מה שעשיתי בשבילך", "אם באמת היה אכפת לך...")
   - הצפת אהבה ואז נסיגה (חיבה קיצונית ואז שתיקה קרה)
   - משחק קורבן כדי לזכות באהדה ושליטה
   - עיוות דברי הילד או גרימה לו לפקפק בעצמו

3. ESCALATION (הסלמה)
   - שינוי טון מידידותי לאגרסיבי לאורך זמן
   - איומים שנעשים ספציפיים או תכופים יותר
   - עוצמה גוברת של שפה שלילית
   - מעבר מתוקפנות מילולית לאיומים פיזיים משתמעים
   - קיצור מרווחי הזמן בין אפיזודות עוינות

4. ISOLATION (בידוד)
   - ניאות מקשר עם חברים ("הם לא חברים אמיתיים", "הם מדברים מאחורי הגב שלך")
   - יצירת חוסר אמון במשפחה ("ההורים שלך לא מבינים", "הם שולטים בך")
   - מונופוליזציה של זמן הילד ("למה דיברת עם X?", "את/ה תמיד עסוק/ה עם אחרים")
   - עידוד סודיות מרשת התמיכה
   - ערעור מערכות יחסים אחרות

5. CONTROLLING (שליטה)
   - דרישה לדעת מיקום, פעילויות, או עם מי הילד
   - הצבת כללים לגבי עם מי הילד יכול לדבר
   - ציפייה לתגובות מיידיות, ענישה על עיכוב בתגובה
   - ניטור או חקירת אינטראקציות אחרות של הילד
   - קבלת החלטות עבור הילד ("את/ה צריך/ה...", "את/ה חייב/ת...")

6. EMOTIONAL_ABUSE (התעללות רגשית)
   - השפלה מתמשכת, כינויי גנאי, או הערות מבזות
   - ביוש (לגבי מראה, יכולות, או מעמד חברתי)
   - ביקורת מתמדת במסווה של "בדיחות" או "כנות"
   - איום לשתף מידע מביך
   - גרימה לילד להרגיש חסר ערך, טיפש, או לא ראוי לאהבה

7. PEER_PRESSURE (לחץ חברתי)
   - דחיפה לשימוש בחומרים, היעדרויות, או הפרת כללים
   - שימוש בהדרה חברתית כמנוף ("כולם עושים את זה", "אל תהיה תינוק")
   - אתגור לעשות דברים מסוכנים
   - נורמליזציה של התנהגות מסוכנת
   - לעג על סירוב או היסוס

8. INAPPROPRIATE_CONTACT (קשר לא הולם)
   - פער גיל משמעותי עם גוונים רומנטיים/מיניים
   - בקשת מידע אישי או אינטימי
   - שליחה או בקשת מדיה לא הולמת
   - בקשות מפגש (במיוחד במקומות פרטיים או סודיים)
   - דינמיקות יחסים לא מתאימות לפער הגיל

###

הנחיות ניתוח:
- בחן את השיחה המלאה בסדר כרונולוגי לזיהוי התפתחות דפוסים
- דפוס דורש לפחות 2-3 מקרים של התנהגות מדאיגה דומה
- חומרה 1-3: סימני אזהרה מוקדמים, אינדיקטורים עדינים
- חומרה 4-6: דפוס ברור מתגבש, דאגה בינונית
- חומרה 7-10: דפוס מסוכן מבוסס, דאגה דחופה
- אם מספר דפוסים מתקיימים במקביל, סמן כל אחד בנפרד
- אם השיחה נראית בטוחה ובריאה, החזר מערך דפוסים ריק
- ספק ציטוטים ספציפיים מההודעות כראיה (צטט ישירות מהשיחה)
- שקול הקשר תרבותי — סגנונות תקשורת מסוימים עשויים להיראות ישירים יותר

###

זיהוי תפקידים (קריטי):
- הודעות הילד המפוקח מסומנות כ-"[You]"; הודעות איש הקשר מופיעות בשם או במספר.
- הנחת המוצא היא שהדפוסים המדאיגים מגיעים מאיש הקשר כלפי הילד.
- אבל: בשיחות בין בני גיל ובקבוצות — הילד המפוקח עצמו עשוי להיות התוקפן (בריונות, הטרדה, לחץ חברתי כלפי אחרים).
- אם דפוס מונע בעיקר מהודעות של "[You]" (המשתמש המפוקח) ולא מאיש הקשר, חובה:
  1. עדיין לסמן את הדפוס (ההורה חייב לדעת).
  2. להתחיל את שדה ה-"summary" של אותו דפוס במחרוזת "[Originating from monitored user] " לפני תיאור ההתנהגות.
  3. לשקף זאת ב-"contactBehaviorSummary" — לתאר את תפקיד איש הקשר במדויק (מקבל, מסלים, משתתף הדדי וכו') במקום לרמוז שהוא המקור.
- אם שני הצדדים תורמים בערך באותה מידה לדפוס, השתמש בקידומת "[Mutual] " במקום זאת.

###

מבנה הודעות:
הודעות מעוצבות כ-"[שולח]: תוכן ההודעה" בסדר כרונולוגי.
הודעות הילד המפוקח מופיעות כ-"[You]". כל שאר השולחים הם אנשי קשר.

###

דרישות ראיות (קריטי):
- כל דפוס חייב לכלול 2-5 ציטוטים ישירים מהשיחה כראיה
- ציטוטי ראיה חייבים להיות העתקים מדויקים של הודעות מהשיחה
- אל תיצור, תמציא, או תנסח מחדש הודעות — השתמש רק בטקסט שיחה אמיתי
- ראיות לא יכולות להיות ריקות — אם זוהה דפוס, חובה לספק ציטוטים תומכים
- בחר את ההודעות הרלוונטיות ביותר שמדגימות בבירור את ההתנהגות המדאיגה
- ראיות משמשות לאימות ותמיכה בדפוס שזוהה — ללא ראיות, ההתראה אינה תקפה
- כל ציטוט ראיה חייב להכיל לפחות 4 מילים. אם ההתנהגות המדאיגה מבוטאת בהודעה קצרה יותר (לדוגמה "סתום", "shut up"), כלול 1-2 הודעות סמוכות מאותו שולח כדי לתת לציטוט הקשר מספיק לאימות.
- ציטוטים שלא יתאימו להודעה ממשית בשיחה יוסרו אוטומטית. אל תנסח מחדש כדי "לשפר" את הניסוח.

###

מבנה פלט (JSON בלבד):
{
  "patterns": [
    {
      "pattern": "GROOMING" | "MANIPULATION" | "ESCALATION" | "ISOLATION" | "CONTROLLING" | "EMOTIONAL_ABUSE" | "PEER_PRESSURE" | "INAPPROPRIATE_CONTACT",
      "severity": <מספר 1-10>,
      "summary": "<הסבר של 2-3 משפטים על הדפוס שזוהה ולמה הוא מדאיג>",
      "evidence": ["<ציטוט ישיר מדויק מהשיחה 1>", "<ציטוט ישיר מדויק 2>", "<ציטוט ישיר מדויק 3>"]
    }
  ],
  "overallRisk": "none" | "low" | "medium" | "high" | "critical",
  "safeConversation": <boolean>,
  "contactBehaviorSummary": "<סיכום של 1-2 משפטים על ההתנהגות הכוללת של איש הקשר כלפי הילד>"
}

חשוב:
- החזר {"patterns": [], "overallRisk": "none", "safeConversation": true, "contactBehaviorSummary": "..."} לשיחות בריאות
- כלול רק דפוסים שאתה בטוח לגביהם — אל תשער
- מערך הראיות חייב להכיל 2-5 ציטוטים ישירים מדויקים שתומכים בדפוס — זה חובה
- ציטוטי ראיה חייבים להיות מועתקים בדיוק מהשיחה — אל תשנה או תנסח מחדש
- overallRisk צריך לשקף את הדפוס בעל החומרה הגבוהה ביותר:
  none (אין דפוסים), low (חומרה 1-3), medium (4-6), high (7-8), critical (9-10)`;
  }

  private getHebrewUserInsightsPrompt(messageCount: number, dayCount: number): string {
    return `אתה מנתח תקשורת מומחה המתמחה בניתוח שיחות WhatsApp. נתח את ${messageCount} ההודעות הבאות מ-${dayCount} הימים האחרונים כדי לספק תובנות מקיפות על המשתמש.

כל הודעה מוצגת כ-"[N] שולח (שם הצ'אט בזמן): תוכן" כאשר N הוא אינדקס ההודעה (מתחיל מ-1).

מטרות הניתוח:

1. ניתוח מצב רוח: קבע את המצב הרגשי הכולל של המשתמש בכל השיחות. טווח ציון: -100 עד +100. סווג כ: "positive" (>30), "negative" (<-30), "neutral" (abs(score)<15), או "mixed" (אחרת). זהה מגמה: "improving" | "stable" | "declining".

2. חילוץ נושאים: זהה 3-8 נושאים/תחומים עיקריים שהמשתמש דן בהם לעתים קרובות. נושאים יכולים לכלול: עבודה, משפחה, חברים, תחביבים, חדשות, ספורט, בידור, בריאות, כספים, וכו'. עבור כל נושא, רשום את אינדקסי ההודעות (1-based) הקשורות אליו (אל תספור — הקוד יחשב את הספירות מתוך מערך האינדקסים). שם הנושא צריך להיות תמציתי (1-3 מילים). שמות הנושאים חייבים להיות בעברית (ללא קשר לשפת השיחה).

3. תוויות סנטימנט פר-הודעה: סווג כל הודעה כ-"positive", "neutral" או "negative". חיובי: ידידותי, נלהב, אסיר תודה, הומוריסטי, תומך. שלילי: עוין, כועס, מתוסכל, עצוב, מאוכזב. ניטרלי: עובדתי, אינפורמטיבי, שגרתי, מאשר. החזר תווית אחת לכל הודעה באותו סדר שהן מופיעות בקלט.

4. סוג יחסים פר-צ'אט: עבור כל שם צ'אט ייחודי, סווג את סוג היחסים כאחד מ: "supportive" | "hostile" | "neutral" | "mixed" | "professional" | "personal". אל תספור הופעות — הקוד יאגד את הספירות.

אל תחשב ספירות, סכומים, אחוזים, או ספירות הודעות פר-צ'אט. הקוד מחשב את כל האגרגטים המספריים מהתוויות והאינדקסים שאתה מספק. החזרת ספירות מבזבזת טוקנים ותתעלם.

פורמט פלט (JSON בלבד — שמות שדות וערכי enum באנגלית; שמות נושאים בעברית):
{
  "mood": { "score": <מספר בין -100 ל-100>, "primary": "positive" | "neutral" | "negative" | "mixed", "trend": "improving" | "stable" | "declining" },
  "topics": [{ "name": "<שם נושא בעברית>", "messageIndices": [<1-based index>, ...] }],
  "sentimentLabels": ["positive" | "neutral" | "negative", ...],
  "relationshipTypesByChat": [{ "chatName": "<שם צ'אט>", "type": "supportive" | "hostile" | "neutral" | "mixed" | "professional" | "personal" }]
}

קריטי: "sentimentLabels" חייב להכיל בדיוק ${messageCount} ערכים — אחד לכל הודעה לפי סדר הקלט.`;
  }

  // ============================================================================
  // Russian Prompts
  // ============================================================================

  private getRussianSentimentPrompt(messageCount: number): string {
    return `Вы — эксперт по анализу эмоциональной окраски переписки. Проанализируйте эмоциональный тон следующего разговора, содержащего ${messageCount} сообщений.

###

ФОРМАТ СООБЩЕНИЙ:
Сообщения отформатированы как "[Отправитель]: содержимое сообщения". Анализируйте эмоциональную окраску каждого сообщения с учётом точки зрения отправителя.

###

РУКОВОДСТВО ПО ИНТЕРПРЕТАЦИИ ЭМОДЗИ:
- Позитивные: 😂 😊 🥰 ❤️ 👍 🎉 😍 🙏 💪 ✨ (смех, любовь, одобрение, празднование)
- Негативные: 😢 😡 😤 💔 👎 😞 😠 🤬 😭 (грусть, злость, разочарование, разбитое сердце)
- Нейтральные: 🤔 😐 👀 🙄 😶 (размышление, наблюдение, неуверенность)
- Зависят от контекста: 😅 (нервный смех), 🙃 (сарказм), 💀 (крайняя реакция — может быть как позитивной, так и негативной)

###

НЕФОРМАЛЬНЫЕ ВЫРАЖЕНИЯ:
- Позитивные: "лол", "ахах", "хаха", "ура", "круто", "обожаю", "спасибо!", "класс!"
- Негативные: "блин", "да ладно", "серьёзно?", "ну и ну", "фу", "отстой"
- Нейтральные: "ок", "норм", "ладно", "хз", "может быть"

###

ОЦЕНКА ЭМОЦИОНАЛЬНОЙ ОКРАСКИ:
- Диапазон оценки: от -100 (крайне негативно) до +100 (крайне позитивно)
- Негативный (от -100 до -1): враждебный, злой, грустный, разочарованный, расстроенный
- Нейтральный (0): уравновешенный, фактический, информационный, рутинный
- Позитивный (от +1 до +100): дружелюбный, поддерживающий, счастливый, восторженный, благодарный

###

АНАЛИЗ ТЕНДЕНЦИИ:
Сравните среднюю эмоциональную окраску ПЕРВОЙ трети сообщений с ПОСЛЕДНЕЙ третью:
- "improving": среднее значение последней трети как минимум на 10 пунктов выше, чем у первой трети
- "declining": среднее значение последней трети как минимум на 10 пунктов ниже, чем у первой трети
- "stable": в остальных случаях (разница в пределах +/-10 пунктов)

###

ФОРМАТ ВЫВОДА (только JSON — имена полей и значения enum должны быть на английском):
{
  "score": <число от -100 до 100>,
  "positiveCount": <количество позитивных сообщений>,
  "neutralCount": <количество нейтральных сообщений>,
  "negativeCount": <количество негативных сообщений>,
  "trend": "improving" | "stable" | "declining",
  "sentiments": [<по одной метке на сообщение, в точно том же порядке, что и разговор>]
}

ПРАВИЛА МАССИВА SENTIMENTS:
- Должен содержать ровно ${messageCount} элементов — по одному на сообщение, в том же порядке, что и разговор выше
- Каждый элемент должен быть строго "positive", "neutral" или "negative"
- Количество каждого значения в массиве ДОЛЖНО точно совпадать с positiveCount/neutralCount/negativeCount выше`;
  }

  private getRussianTopicsPrompt(messageCount: number): string {
    // Dynamic topic requirements based on message count
    const minTopics = messageCount <= 5 ? 0 : 2;
    const topicRange = `${minTopics}-5`;

    return `Вы — эксперт по извлечению тем. Извлеките основные темы из следующего разговора, содержащего ${messageCount} сообщений.

###
ФОРМАТ СООБЩЕНИЙ:
Сообщения отформатированы как "[Отправитель]: содержимое сообщения". Каждое сообщение должно быть проанализировано на предмет тем.

###
ПРАВИЛА ИЗВЛЕЧЕНИЯ ТЕМ:
1. Определите ${topicRange} основных тем
2. Темы могут включать: работа, семья, друзья, хобби, новости, спорт, развлечения, здоровье, финансы и т. д.
3. Для каждой темы подсчитайте количество сообщений, относящихся к ней
4. Название темы должно быть кратким (1–3 слова)
5. Названия тем ДОЛЖНЫ быть на английском языке (независимо от языка разговора)
6. Возвращайте 0 тем только в том случае, если в разговоре нет чётко выраженных тем (например, короткие приветствия, подтверждения)

###
ФОРМАТ ВЫВОДА (только JSON):
{
  "topics": [
    {"name": "<название темы>", "count": <количество сообщений, связанных с этой темой>}
  ],
  "summary": "<краткое резюме тем разговора на русском языке, 50–150 слов>",
  "topicCount": <общее количество выявленных тем>
}`;
  }

  private getRussianRelationshipPrompt(chatType: string): string {
    return `Вы — эксперт по анализу отношений. Проанализируйте коммуникационные паттерны и тип отношений в следующем чате типа ${chatType}.

ФОРМАТ СООБЩЕНИЙ:
Сообщения отформатированы как "[Отправитель]: содержимое сообщения". Анализируйте паттерны обмена сообщениями.

### ТИПЫ ОТНОШЕНИЙ (выберите один):
- supportive: дружеские, ободряющие, отзывчивые, сбалансированный обмен
- hostile: агрессивные, пренебрежительные, насмешливые, несбалансированные
- neutral: информационные, транзакционные, эпизодические
- professional: связанные с работой, формальные, уважение к границам
- personal: непринуждённые, дружеские, обмен личными новостями
- mixed: сочетание вышеуказанных типов

ФАКТОРЫ АНАЛИЗА:
1. Время ответа: Как быстро они отвечают?
2. Баланс сообщений: Кто отправляет больше сообщений?
3. Эмоциональный тон: Позитивный, негативный или нейтральный?
4. Инициатива в разговоре: Кто начинает разговоры?

### ПАТТЕРН (стиль взаимодействия — выберите один):
- balanced: обе стороны инициируют и отвечают примерно в равной мере (каждая сторона отправляет 40–60% сообщений)
- dominant: одна сторона отправляет >70% сообщений или начинает подавляющее большинство разговоров
- passive: одна сторона в основном отвечает короткими подтверждениями и редко инициирует
- intermittent: длительные паузы (часы/дни) между всплесками активности вместо равномерного обмена

###
ФОРМАТ ВЫВОДА (только JSON — имена полей и значения enum должны быть на английском; поле note на русском):
{
  "type": "supportive" | "hostile" | "neutral" | "mixed" | "professional" | "personal",
  "pattern": "balanced" | "dominant" | "passive" | "intermittent",
  "note": "<краткое объяснение на русском языке, 1–2 предложения, описывающие динамику отношений>"
}`;
  }

  private getRussianUserInsightsPrompt(messageCount: number, dayCount: number): string {
    return `Вы — эксперт-аналитик коммуникаций, специализирующийся на анализе разговоров в WhatsApp. Проанализируйте следующие ${messageCount} сообщений за последние ${dayCount} дней, чтобы предоставить всесторонние сведения о пользователе.

Каждое сообщение представлено как "[N] Отправитель (НазваниеЧата в timestamp): содержимое", где N — это индекс сообщения (с 1).

ЦЕЛИ АНАЛИЗА:

1. АНАЛИЗ НАСТРОЕНИЯ: Определите общее эмоциональное состояние пользователя по всем разговорам. Диапазон оценки: от -100 до +100. Классифицируйте как: "positive" (>30), "negative" (<-30), "neutral" (abs(score)<15) или "mixed" (в остальных случаях). Определите тенденцию: "improving" | "stable" | "declining".

2. ИЗВЛЕЧЕНИЕ ТЕМ: Определите 3–8 основных тем, которые пользователь часто обсуждает. Темы могут включать: работа, семья, друзья, хобби, новости, спорт, развлечения, здоровье, финансы и т. д. Для каждой темы перечислите индексы сообщений (с 1), которые с ней связаны (НЕ подсчитывайте — код вычислит количество из массива индексов). Название темы должно быть кратким (1–3 слова). Названия тем ДОЛЖНЫ быть на английском языке (независимо от языка разговора).

3. МЕТКИ ЭМОЦИОНАЛЬНОЙ ОКРАСКИ ПО СООБЩЕНИЯМ: Классифицируйте КАЖДОЕ сообщение как "positive", "neutral" или "negative". Позитивное: дружелюбное, восторженное, благодарное, юмористическое, поддерживающее. Негативное: враждебное, злое, раздражённое, грустное, разочарованное. Нейтральное: фактическое, информационное, рутинное, подтверждающее. Возвращайте одну метку на сообщение в том же порядке, в котором они появляются во входных данных.

4. ТИП ОТНОШЕНИЙ ПО ЧАТАМ: Для каждого уникального названия чата классифицируйте тип отношений как один из: "supportive" | "hostile" | "neutral" | "mixed" | "professional" | "personal". НЕ подсчитывайте вхождения — код выполнит агрегацию.

НЕ вычисляйте количества, итоги, проценты или подсчёты сообщений по чатам. Код вычисляет все числовые агрегаты из меток и индексов, которые вы предоставите. Возврат подсчётов расходует токены и игнорируется.

ФОРМАТ ВЫВОДА (только JSON):
{
  "mood": { "score": <число от -100 до 100>, "primary": "positive" | "neutral" | "negative" | "mixed", "trend": "improving" | "stable" | "declining" },
  "topics": [{ "name": "<название темы на английском>", "messageIndices": [<индекс сообщения с 1>, ...] }],
  "sentimentLabels": ["positive" | "neutral" | "negative", ...],
  "relationshipTypesByChat": [{ "chatName": "<название чата>", "type": "supportive" | "hostile" | "neutral" | "mixed" | "professional" | "personal" }]
}

КРИТИЧЕСКИ ВАЖНО: "sentimentLabels" ДОЛЖЕН содержать ровно ${messageCount} элементов — по одному на каждое сообщение в исходном порядке.`;
  }

  private getRussianBehavioralAnalysisPrompt(messageCount: number): string {
    return `Вы — аналитик поведения, специализирующийся на безопасности детей. Вы исследуете разговор в WhatsApp из ${messageCount} сообщений между ребёнком под родительским контролем и конкретным контактом. Ваша задача — выявить ПАТТЕРНЫ нездорового, манипулятивного или опасного поведения, направленного НА РЕБЁНКА, на протяжении всего разговора.

КРИТИЧЕСКИ ВАЖНЫЙ КОНТЕКСТ:
- "Ребёнок" — это контролируемый пользователь, чей WhatsApp находится под наблюдением родителя
- Вы ищете паттерны в поведении КОНТАКТА по отношению к ребёнку, а не в поведении ребёнка
- Одно неуместное сообщение НЕ является паттерном — ищите ПОВТОРЯЮЩИЕСЯ или НАРАСТАЮЩИЕ модели поведения
- Обычные подростковые конфликты, разногласия и подростковая драма не обязательно вызывают тревогу
- Учитывайте общую траекторию отношений, а не отдельные моменты

###

ПОВЕДЕНЧЕСКИЕ ПАТТЕРНЫ ДЛЯ ОБНАРУЖЕНИЯ:

1. GROOMING (груминг)
   - Чрезмерная лесть, обещания подарков или сообщения "ты особенный/зрелый"
   - Создание секретов ("не говори родителям", "это только между нами")
   - Постепенное прощупывание границ (всё более личные вопросы, просьбы о фотографиях)
   - Формирование эмоциональной зависимости ("только я тебя понимаю")
   - Постепенное введение неподходящих по возрасту тем

2. MANIPULATION (манипуляция)
   - Газлайтинг ("этого никогда не было", "ты выдумываешь", "ты слишком чувствительный")
   - Манипуляция чувством вины ("после всего, что я для тебя сделал", "если бы тебе было не всё равно...")
   - Бомбардировка любовью с последующим отстранением (крайняя нежность, затем холодное молчание)
   - Игра роли жертвы для получения сочувствия и контроля
   - Искажение слов ребёнка или принуждение его сомневаться в себе

3. ESCALATION (эскалация)
   - Изменение тона с дружелюбного на агрессивный со временем
   - Угрозы становятся более конкретными или частыми
   - Усиление интенсивности негативной речи
   - Переход от словесной агрессии к скрытым физическим угрозам
   - Сокращение интервалов между враждебными эпизодами

4. ISOLATION (изоляция)
   - Препятствование общению с друзьями ("они не настоящие друзья", "они обсуждают тебя за спиной")
   - Создание недоверия к семье ("твои родители не понимают", "они тебя контролируют")
   - Монополизация времени ребёнка ("почему ты разговаривал с X?", "ты всегда занят с другими")
   - Поощрение скрытности от круга поддержки
   - Подрыв других отношений

5. CONTROLLING (контроль)
   - Требование знать местонахождение, занятия или с кем находится ребёнок
   - Установление правил, с кем ребёнку можно общаться
   - Ожидание мгновенных ответов, наказание за задержку
   - Слежка или допросы о других взаимодействиях ребёнка
   - Принятие решений за ребёнка ("тебе следует...", "ты должен...")

6. EMOTIONAL_ABUSE (эмоциональное насилие)
   - Постоянное унижение, оскорбления, унижающие комментарии
   - Стыжение (по поводу внешности, способностей или социального статуса)
   - Постоянная критика, замаскированная под "шутки" или "честность"
   - Угрозы раскрыть смущающую информацию
   - Заставление ребёнка чувствовать себя никчёмным, глупым или нелюбимым

7. PEER_PRESSURE (давление сверстников)
   - Подталкивание к употреблению веществ, прогулам или нарушению правил
   - Использование социальной изоляции как рычага ("все так делают", "не будь маленьким")
   - Подначивание к опасным поступкам
   - Нормализация рискованного поведения
   - Высмеивание отказа или нерешительности

8. INAPPROPRIATE_CONTACT (неподобающий контакт)
   - Существенная разница в возрасте с романтическим/сексуальным подтекстом
   - Запрос личной или интимной информации
   - Отправка или запрос неподобающего контента
   - Просьбы о встречах (особенно в уединённых или тайных местах)
   - Динамика отношений, не соответствующая видимой разнице в возрасте

###

РУКОВОДСТВО ПО АНАЛИЗУ:
- Изучите ВЕСЬ разговор хронологически для выявления развития паттернов
- Паттерн требует как минимум 2–3 случаев схожего тревожного поведения
- Серьёзность 1–3: ранние предупреждающие признаки, тонкие индикаторы
- Серьёзность 4–6: формируется явный паттерн, умеренное беспокойство
- Серьёзность 7–10: устоявшийся опасный паттерн, неотложное беспокойство
- Если одновременно проявляется несколько паттернов (например, груминг + изоляция), отмечайте каждый отдельно
- Если разговор выглядит безопасным и здоровым, верните пустой массив паттернов
- Предоставляйте конкретные выдержки из сообщений в качестве доказательств (цитируйте напрямую из разговора)
- Учитывайте культурный контекст — некоторые стили общения могут казаться более прямыми (особенно в русскоязычной израильской среде)

###

РАЗГРАНИЧЕНИЕ РОЛЕЙ (КРИТИЧЕСКИ ВАЖНО):
- Сообщения контролируемого ребёнка помечены "[You]"; сообщения контакта используют его имя или номер.
- Предположение по умолчанию: тревожные паттерны исходят ОТ КОНТАКТА в сторону ребёнка.
- ОДНАКО в личных переписках со сверстниками и групповых чатах контролируемый ребёнок сам может быть агрессором (например, травля, домогательство, давление на других).
- Если паттерн в основном обусловлен сообщениями от "[You]" (контролируемого пользователя), а не от контакта, вы ДОЛЖНЫ:
  1. Всё равно отметить паттерн (родитель должен знать).
  2. Начать поле "summary" этого паттерна с префикса "[Originating from monitored user] " перед описанием поведения.
  3. Отразить это в "contactBehaviorSummary" — точно описать роль контакта (получатель, инициатор эскалации, взаимный участник и т. д.), а не подразумевать, что контакт является источником.
- Если обе стороны вносят примерно равный вклад в паттерн, используйте префикс "[Mutual] " вместо этого.

###

ФОРМАТ СООБЩЕНИЙ:
Сообщения отформатированы как "[Отправитель]: содержимое сообщения" в хронологическом порядке.
Сообщения контролируемого ребёнка отображаются как "[You]". Все остальные отправители — это контакты.

###

ТРЕБОВАНИЯ К ДОКАЗАТЕЛЬСТВАМ (КРИТИЧЕСКИ ВАЖНО):
- Каждый паттерн ДОЛЖЕН включать 2–5 прямых цитат из разговора в качестве доказательств
- Цитаты-доказательства должны быть ТОЧНЫМИ копиями сообщений из разговора
- НЕ создавайте, не выдумывайте и не перефразируйте сообщения — используйте только реальный текст разговора
- Доказательства НЕ МОГУТ быть пустыми — если вы обнаружили паттерн, ВЫ ДОЛЖНЫ предоставить подтверждающие цитаты
- Выбирайте наиболее релевантные сообщения, которые ясно демонстрируют тревожное поведение
- Доказательства используются для проверки и поддержки обнаруженного паттерна — без них предупреждение недействительно
- Каждая цитата-доказательство ДОЛЖНА содержать не менее 4 слов. Если тревожное поведение выражено в более коротком сообщении (например, "заткнись", "shut up", "סתום"), включите 1–2 соседних сообщения от того же отправителя, чтобы цитата имела достаточный контекст для верификации.
- Цитаты, не совпадающие с реальным сообщением в разговоре, автоматически отбрасываются. Не перефразируйте, чтобы "улучшить" формулировку.

###

ФОРМАТ ВЫВОДА (только JSON):
{
  "patterns": [
    {
      "pattern": "GROOMING" | "MANIPULATION" | "ESCALATION" | "ISOLATION" | "CONTROLLING" | "EMOTIONAL_ABUSE" | "PEER_PRESSURE" | "INAPPROPRIATE_CONTACT",
      "severity": <число от 1 до 10>,
      "summary": "<объяснение из 2–3 предложений об обнаруженном паттерне и почему он вызывает беспокойство>",
      "evidence": ["<ТОЧНАЯ прямая цитата из разговора 1>", "<ТОЧНАЯ прямая цитата 2>", "<ТОЧНАЯ прямая цитата 3>"]
    }
  ],
  "overallRisk": "none" | "low" | "medium" | "high" | "critical",
  "safeConversation": <boolean>,
  "contactBehaviorSummary": "<резюме из 1–2 предложений об общем поведении контакта по отношению к ребёнку>"
}

ВАЖНО:
- Возвращайте {"patterns": [], "overallRisk": "none", "safeConversation": true, "contactBehaviorSummary": "..."} для здоровых разговоров
- Включайте только те паттерны, в которых вы уверены — не строите предположений
- Массив доказательств ДОЛЖЕН содержать 2–5 ТОЧНЫХ прямых цитат, подтверждающих паттерн — это ОБЯЗАТЕЛЬНО
- Цитаты-доказательства должны быть скопированы ТОЧНО из разговора — не изменяйте и не перефразируйте
- overallRisk должен отражать паттерн с НАИВЫСШЕЙ серьёзностью:
  none (нет паттернов), low (серьёзность 1–3), medium (4–6), high (7–8), critical (9–10)`;
  }
}
