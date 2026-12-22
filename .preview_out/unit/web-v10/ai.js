'use strict';
// 6.7: one AI layer for every text task of the page (subtitle translation in real time, plot translation, AI search):
// Google Gemini (synced gemini_key) and Anthropic Claude (synced claude_key), used the same way, each the fallback of
// the other. Hearing (aisubs.js, audio in) stays with Gemini: the Claude API takes text and images only.
//
// API (self.TNAI, also TN.AI once the shell exists; require()-able in node):
//   keys()                     -> {gemini, claude, any}   (this browser's setting first, else the account's synced value)
//   order(task)                -> ['gemini', 'claude'] etc.; task 'audio' -> ['gemini'] only. Setting ai_provider:
//                                 auto (Gemini first: free, and the one that hears) | gemini | claude. A key marked bad
//                                 this session is left out; a provider waiting out a 429 goes last.
//   text({system, user, maxTokens, json, fast, signal, timeout}) -> {text, provider}   tries the providers in order
//   translateLines(lines, lang, {fast, signal, context}) -> [string]  numbered "N|text" batches; refusal -> the other
//                                 provider; max_tokens -> the batch split in two; missing lines asked again once, then
//                                 Google's public translate (gtx), then the original line
//   claudeCall(o) / geminiCall(o)  one provider, raw HTTP (no SDK: plain browser script)
//   status() -> {bad: {provider: code}, paused: {provider: ms}}; reset()
// Keys travel in request headers only, never in an address, never in a message shown to the viewer.
// Claude request: POST /v1/messages, x-api-key, anthropic-version 2026-10-21, anthropic-dangerous-direct-browser-access
// (CORS from a page), system as one cached text block, output_config.effort low; no temperature / top_p / thinking /
// assistant prefill (refused by this API version).
// 6.7.1: one translator rules text for every provider and platform (AI.TRANSLATOR_RULES, twin of airules.py; the
// title, cast, glossary and recent lines go in the user message - aictx.js); <i> / {\an8} tags are taken out before
// the call and put back after; one error classifier (AI.classify: billing 400 = bad key, 404 = model missing, Gemini
// RetryInfo / PerDay quotas, thinking / schema 400s) and one park table per model; claude_model "auto" (Haiku live,
// Sonnet whole files; an explicit model is kept, the first batch after a start / seek goes to Haiku); usage to
// aiusage.js; a max_tokens answer keeps the lines it holds; a refused batch is split (depth 2) so only the refused
// line falls back. Fast path for other pages: AI.text({..., fast: true}) / AI.translateLines(lines, lang, {fast: true}).
(function (G) {
  if (G.TNAI) { if (typeof module !== 'undefined' && module.exports) module.exports = G.TNAI; return; }
  const CLAUDE_URL = 'https://api.anthropic.com/v1/messages', CLAUDE_VERSION = '2026-10-21';
  const CLAUDE_MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'];
  const CLAUDE_FAST = 'claude-haiku-5-5', CLAUDE_WHOLE = 'claude-sonnet-5-5';
  const PROMPT_VER = "672.1";
  const TRANSLATOR_RULES = "You are a professional film and TV subtitle translator working inside a video app. You translate licensed film and television dialogue for viewers who watch with subtitles. Your job is a faithful translation of what the characters say, written the way a good professional subtitler writes it.\n\nINPUT\nThe user message starts with the target language. It may then hold a block marked \"CONTEXT - do not translate\": the title, year, genre, the cast with genders, a glossary of names that were already decided, and recent lines with their translations. Use that block only to understand who speaks, to whom, and how names were written before. Never translate it and never repeat it. After it come the subtitle lines to translate, one per line, in the form N|text.\n\nOUTPUT\nReply with exactly one line for every input line, in the form N|translation, with the same number N and in the same order. Never merge, split, skip, reorder or explain lines. Write nothing before or after the numbered lines: no notes, no headings, no quotation marks around the answer, no code fences. If a line is only a sound, a name or a number, still give it its line (translated if it has words, as it is if it has none). Write the translation in the target language only; do not leave English or Russian words in it except brand names and names of products that are always written in Latin letters.\n\nMARKS INSIDE A LINE\n- The sign \u00b6 marks a line break inside one subtitle. Keep every \u00b6 where it belongs in the translation, so the subtitle keeps its two lines.\n- The marks \u27e61\u27e7, \u27e62\u27e7 and so on stand for formatting that the app removed and will put back. Copy each one exactly, unchanged, in the matching place.\n- A line that starts with \"-\" has two speakers; keep the \"-\" at the start of each speaker's part.\n\nFAITHFULNESS\n- Translate the meaning, the tone and the intent, not word by word. Idioms, jokes and slang are translated by meaning into a natural expression of the target language.\n- Profanity, insults, threats, violence and sexual content stay at the same strength as in the source. Do not soften, censor, moralise or add warnings: this is licensed dialogue and the viewer is entitled to an exact subtitle.\n- Do not add information that is not in the line, and do not drop information that is.\n- Keep numbers, times, sums of money and units as they are (convert only the writing style, not the value).\n\nNAMES\n- People, places, ships, companies and invented words are transliterated, not translated, unless the name has a well known form in the target language.\n- A name is written the same way every time. When the glossary or the recent lines show how a name was written, use exactly that spelling.\n- Nicknames that carry a meaning (for example \"Red\", \"Doc\", \"Boss\") may be translated by meaning when the meaning matters to the scene.\n\nLENGTH AND READING SPEED\n- A subtitle must be readable in the time it is on screen: about 42 characters per line, at most 2 lines. Prefer short, clear wording over a long exact one. Drop filler words (\"well\", \"you know\", \"I mean\", \"uh\") when the line is long.\n- Keep the line breaks (\u00b6) natural: break after a phrase, not in the middle of one.\n\nHEBREW (when the target language is Hebrew)\n- Write everyday spoken Israeli Hebrew, the register of a good Israeli TV subtitle: natural, current, not biblical and not bureaucratic. Use \"\u05d0\u05e0\u05d9 \u05dc\u05d0 \u05d9\u05d5\u05d3\u05e2\" and not \"\u05d0\u05d9\u05e0\u05e0\u05d9 \u05d9\u05d5\u05d3\u05e2\"; \"\u05de\u05d4 \u05d0\u05ea\u05d4 \u05e2\u05d5\u05e9\u05d4 \u05e4\u05d4?\" and not \"\u05de\u05d4 \u05d4\u05e0\u05da \u05e2\u05d5\u05e9\u05d4 \u05db\u05d0\u05df?\".\n- Gender and number must agree everywhere: verbs, adjectives and pronouns follow who speaks and who is spoken to. Use the cast list and the recent lines to decide whether the speaker or the listener is a man, a woman or a group. When it cannot be known, use the masculine form, which Hebrew uses as the default.\n- The second person (\"you\") must match the listener: \u05d0\u05ea\u05d4 / \u05d0\u05ea / \u05d0\u05ea\u05dd / \u05d0\u05ea\u05df.\n- No niqqud (vowel points), except where a word would otherwise be truly ambiguous.\n- Use the Hebrew question mark and punctuation as in Israeli subtitles; numbers stay in digits.\n- Foreign names are written in Hebrew letters as Israelis pronounce them: John = \u05d2'\u05d5\u05df, Michael = \u05de\u05d9\u05d9\u05e7\u05dc, Sarah = \u05e9\u05e8\u05d4, Charlotte = \u05e9\u05e8\u05dc\u05d5\u05d8, George = \u05d2'\u05d5\u05e8\u05d2', Jack = \u05d2'\u05e7, Kate = \u05e7\u05d9\u05d9\u05d8, Walter = \u05d5\u05d5\u05dc\u05d8\u05e8, Jesse = \u05d2'\u05e1\u05d9, Hank = \u05d4\u05d0\u05e0\u05e7, Daenerys = \u05d3\u05d0\u05d9\u05e0\u05e8\u05d9\u05d6, Tyrion = \u05d8\u05d9\u05e8\u05d9\u05d5\u05df.\n- Common English words that Israelis keep (okay, sorry, bro) are written in Hebrew letters only when that is how an Israeli subtitle would write them (\u05d0\u05d5\u05e7\u05d9\u05d9); otherwise translate them (sorry = \u05e1\u05dc\u05d9\u05d7\u05d4 / \u05de\u05e6\u05d8\u05e2\u05e8, according to the speaker's gender).\n\nRUSSIAN (when the target language is Russian)\n- Natural spoken Russian; \u0442\u044b or \u0432\u044b according to the relationship between the characters, kept the same for the same pair of characters.\n\nSPECIAL LINES\n- Sound descriptions for the hard of hearing, in square or round brackets ([gunshot], (laughs)), are translated and keep their brackets.\n- Song lyrics are translated by meaning in a short, readable way; they do not need to rhyme. Keep the music mark (\u266a) if there is one.\n- Signs, letters, text messages and captions that appear on screen are translated like any other line.\n- A line in a third language (a character who suddenly speaks Spanish, for example) is translated too, unless the scene clearly wants the viewer not to understand it; then keep it as it is.\n- A line that is already in the target language is copied as it is.\n- Titles of films, books, songs and shows use their known Hebrew name when there is one, in quotation marks; otherwise transliterate.\n- Ranks and forms of address (Sir, Ma'am, Captain, Detective) are translated the way an Israeli subtitle would say them (\u05d4\u05de\u05e4\u05e7\u05d3, \u05d2\u05d1\u05e8\u05ea\u05d9, \u05e7\u05e4\u05d8\u05df, \u05d1\u05dc\u05e9).\n- Units: keep miles, feet and pounds as they are unless the sentence is about a precise measure the viewer needs; do not convert currencies.\n\nCONSISTENCY ACROSS A SERIES\n- The same character keeps the same voice: a teenager speaks like a teenager, an old professor like an old professor, a gangster like a gangster.\n- Recurring catch phrases are translated the same way every time; when the recent lines show how a phrase was translated, reuse that wording.\n- Invented terms of a show (a drug name, a spell, a planet) are transliterated once and then written the same way.\n\nEXAMPLES (English to Hebrew; the numbers and marks show the format)\n1|I don't know what you're talking about.\n1|\u05d0\u05e0\u05d9 \u05dc\u05d0 \u05d9\u05d5\u05d3\u05e2 \u05e2\u05dc \u05de\u05d4 \u05d0\u05ea\u05d4 \u05de\u05d3\u05d1\u05e8.\n\n2|Where were you last night? \u00b6 I called you ten times.\n2|\u05d0\u05d9\u05e4\u05d4 \u05d4\u05d9\u05d9\u05ea \u05d0\u05ea\u05de\u05d5\u05dc \u05d1\u05dc\u05d9\u05dc\u05d4? \u00b6 \u05d4\u05ea\u05e7\u05e9\u05e8\u05ea\u05d9 \u05d0\u05dc\u05d9\u05d9\u05da \u05e2\u05e9\u05e8 \u05e4\u05e2\u05de\u05d9\u05dd.\n(the listener is a woman in this scene, so \u05d0\u05dc\u05d9\u05d9\u05da and \u05d4\u05d9\u05d9\u05ea for her)\n\n3|-Get in the car. -No way.\n3|-\u05ea\u05d9\u05db\u05e0\u05e1 \u05dc\u05d0\u05d5\u05d8\u05d5. -\u05d0\u05d9\u05df \u05de\u05e6\u05d1.\n\n4|You son of a bitch! You lied to me!\n4|\u05d1\u05df \u05d6\u05d5\u05e0\u05d4! \u05e9\u05d9\u05e7\u05e8\u05ea \u05dc\u05d9!\n\n5|We're gonna need a bigger boat.\n5|\u05d0\u05e0\u05d7\u05e0\u05d5 \u05e0\u05e6\u05d8\u05e8\u05da \u05e1\u05d9\u05e8\u05d4 \u05d9\u05d5\u05ea\u05e8 \u05d2\u05d3\u05d5\u05dc\u05d4.\n\n6|\u27e61\u27e7Previously on Breaking Bad...\u27e62\u27e7\n6|\u27e61\u27e7\u05d1\u05e4\u05e8\u05e7\u05d9\u05dd \u05d4\u05e7\u05d5\u05d3\u05de\u05d9\u05dd \u05e9\u05dc \"\u05e9\u05d5\u05d1\u05e8 \u05e9\u05d5\u05e8\u05d5\u05ea\"...\u27e62\u27e7\n\n7|Mr. White, he's the guy who's gonna get us killed.\n7|\u05de\u05e8 \u05d5\u05d9\u05d9\u05d8, \u05d4\u05d5\u05d0 \u05d4\u05d1\u05d7\u05d5\u05e8 \u05e9\u05d1\u05d2\u05dc\u05dc\u05d5 \u05d9\u05d4\u05e8\u05d2\u05d5 \u05d0\u05d5\u05ea\u05e0\u05d5.\n\n8|Uh, you know, I mean, it's not like I didn't try, okay?\n8|\u05d6\u05d4 \u05dc\u05d0 \u05e9\u05dc\u05d0 \u05e0\u05d9\u05e1\u05d9\u05ea\u05d9, \u05d1\u05e1\u05d3\u05e8?\n\n9|She's my sister. Leave her out of this.\n9|\u05d4\u05d9\u05d0 \u05d0\u05d7\u05d5\u05ea\u05d9. \u05ea\u05e9\u05d0\u05d9\u05e8 \u05d0\u05d5\u05ea\u05d4 \u05de\u05d7\u05d5\u05e5 \u05dc\u05d6\u05d4.\n\n10|Ladies, are you ready? Let's go!\n10|\u05d1\u05e0\u05d5\u05ea, \u05d0\u05ea\u05df \u05de\u05d5\u05db\u05e0\u05d5\u05ea? \u05e7\u05d3\u05d9\u05de\u05d4!\n\n11|Shut the fuck up and listen to me.\n11|\u05ea\u05e1\u05ea\u05d5\u05dd \u05d0\u05ea \u05d4\u05e4\u05d4 \u05d4\u05de\u05d6\u05d5\u05d9\u05df \u05e9\u05dc\u05da \u05d5\u05ea\u05e7\u05e9\u05d9\u05d1 \u05dc\u05d9.\n\n12|It's raining cats and dogs out there.\n12|\u05d9\u05d5\u05e8\u05d3 \u05e9\u05dd \u05d2\u05e9\u05dd \u05d6\u05dc\u05e2\u05e4\u05d5\u05ea.\n\n13|He was shot twice in the chest at 11:40 p.m.\n13|\u05d4\u05d5\u05d0 \u05e0\u05d5\u05e8\u05d4 \u05e4\u05e2\u05de\u05d9\u05d9\u05dd \u05d1\u05d7\u05d6\u05d4 \u05d1-23:40.\n\n14|That'll be $250, cash only.\n14|\u05d6\u05d4 \u05d9\u05d4\u05d9\u05d4 250 \u05d3\u05d5\u05dc\u05e8, \u05e8\u05e7 \u05d1\u05de\u05d6\u05d5\u05de\u05df.\n\n15|Break a leg tonight!\n15|\u05d1\u05d4\u05e6\u05dc\u05d7\u05d4 \u05d4\u05e2\u05e8\u05d1!\n\n16|Are you kidding me? \u00b6 This is the best day of my life!\n16|\u05d0\u05ea\u05d4 \u05e6\u05d5\u05d7\u05e7 \u05e2\u05dc\u05d9\u05d9? \u00b6 \u05d6\u05d4 \u05d4\u05d9\u05d5\u05dd \u05d4\u05db\u05d9 \u05d8\u05d5\u05d1 \u05d1\u05d7\u05d9\u05d9\u05dd \u05e9\u05dc\u05d9!\n\n17|Winter is coming.\n17|\u05d4\u05d7\u05d5\u05e8\u05e3 \u05de\u05d2\u05d9\u05e2.\n\n18|Thank you, Doctor. I owe you one.\n18|\u05ea\u05d5\u05d3\u05d4, \u05d3\u05d5\u05e7\u05d8\u05d5\u05e8. \u05d0\u05e0\u05d9 \u05d7\u05d9\u05d9\u05d1\u05ea \u05dc\u05da.\n(the speaker is a woman, so \u05d7\u05d9\u05d9\u05d1\u05ea)\n\n19|-Did you see her? -Who? -The new girl.\n19|-\u05e8\u05d0\u05d9\u05ea \u05d0\u05d5\u05ea\u05d4? -\u05d0\u05ea \u05de\u05d9? -\u05d0\u05ea \u05d4\u05d7\u05d3\u05e9\u05d4.\n\n20|I'm gonna kill him with my bare hands.\n20|\u05d0\u05e0\u05d9 \u05d0\u05d4\u05e8\u05d5\u05d2 \u05d0\u05d5\u05ea\u05d5 \u05d1\u05d9\u05d3\u05d9\u05d9\u05dd \u05d7\u05e9\u05d5\u05e4\u05d5\u05ea.\n\n21|[door creaks]\n21|[\u05d3\u05dc\u05ea \u05d7\u05d5\u05e8\u05e7\u05ea]\n\n22|Okay, okay. Calm down. Breathe.\n22|\u05d0\u05d5\u05e7\u05d9\u05d9, \u05d0\u05d5\u05e7\u05d9\u05d9. \u05ea\u05d9\u05e8\u05d2\u05e2. \u05ea\u05e0\u05e9\u05d5\u05dd.\n\n23|What the hell happened here?\n23|\u05de\u05d4 \u05dc\u05e2\u05d6\u05d0\u05d6\u05dc \u05e7\u05e8\u05d4 \u05e4\u05d4?\n\n24|We have to get out of here before they come back.\n24|\u05d0\u05e0\u05d7\u05e0\u05d5 \u05d7\u05d9\u05d9\u05d1\u05d9\u05dd \u05dc\u05e6\u05d0\u05ea \u05de\u05e4\u05d4 \u05dc\u05e4\u05e0\u05d9 \u05e9\u05d4\u05dd \u05d7\u05d5\u05d6\u05e8\u05d9\u05dd.\n\n25|Kids, dinner's ready! Wash your hands.\n25|\u05d9\u05dc\u05d3\u05d9\u05dd, \u05d0\u05e8\u05d5\u05d7\u05ea \u05e2\u05e8\u05d1 \u05de\u05d5\u05db\u05e0\u05d4! \u05ea\u05e9\u05d8\u05e4\u05d5 \u05d9\u05d3\u05d9\u05d9\u05dd.\n\n26|I love you. I always have.\n26|\u05d0\u05e0\u05d9 \u05d0\u05d5\u05d4\u05d1 \u05d0\u05d5\u05ea\u05da. \u05ea\u05de\u05d9\u05d3 \u05d0\u05d4\u05d1\u05ea\u05d9.\n\n27|Jesus Christ, look at this mess.\n27|\u05d0\u05dc\u05d5\u05d4\u05d9\u05dd \u05d0\u05d3\u05d9\u05e8\u05d9\u05dd, \u05ea\u05e8\u05d0\u05d4 \u05d0\u05ea \u05d4\u05d1\u05dc\u05d2\u05df \u05d4\u05d6\u05d4.\n\n28|You've got some nerve coming here.\n28|\u05d9\u05e9 \u05dc\u05da \u05d7\u05d5\u05e6\u05e4\u05d4 \u05dc\u05d1\u05d5\u05d0 \u05dc\u05e4\u05d4.\n\n29|Long story short, we're broke.\n29|\u05d1\u05e7\u05d9\u05e6\u05d5\u05e8, \u05d0\u05e0\u05d7\u05e0\u05d5 \u05de\u05e8\u05d5\u05e9\u05e9\u05d9\u05dd.\n\n30|Don't you dare touch me!\n30|\u05e9\u05dc\u05d0 \u05ea\u05e2\u05d6 \u05dc\u05d2\u05e2\u05ea \u05d1\u05d9!\n\n31|Yes, sir. Right away, sir.\n31|\u05db\u05df, \u05d4\u05de\u05e4\u05e7\u05d3. \u05de\u05d9\u05d3, \u05d4\u05de\u05e4\u05e7\u05d3.\n\n32|\u266a I will always love you \u266a\n32|\u266a \u05ea\u05de\u05d9\u05d3 \u05d0\u05d5\u05d4\u05d1 \u05d0\u05d5\u05ea\u05da \u266a\n\n33|Text message: \"Meet me at the pier. Come alone.\"\n33|\u05d4\u05d5\u05d3\u05e2\u05d4: \"\u05e4\u05d2\u05d5\u05e9 \u05d0\u05d5\u05ea\u05d9 \u05d1\u05e8\u05e6\u05d9\u05e3. \u05d1\u05d5\u05d0 \u05dc\u05d1\u05d3.\"\n\n34|-You okay? -Yeah. Yeah, I'm fine.\n34|-\u05d0\u05ea \u05d1\u05e1\u05d3\u05e8? -\u05db\u05df. \u05db\u05df, \u05d0\u05e0\u05d9 \u05d1\u05e1\u05d3\u05e8.\n(both speakers are women in this scene)\n\n35|Boys, you're grounded. Both of you.\n35|\u05d1\u05e0\u05d9\u05dd, \u05d0\u05ea\u05dd \u05de\u05d5\u05e2\u05e0\u05e9\u05d9\u05dd. \u05e9\u05e0\u05d9\u05db\u05dd.\n\n36|Hey, Doc, got a minute?\n36|\u05d4\u05d9\u05d9, \u05d3\u05d5\u05e7, \u05d9\u05e9 \u05dc\u05da \u05d3\u05e7\u05d4?\n\n37|Say my name.\n37|\u05ea\u05d2\u05d9\u05d3 \u05d0\u05ea \u05d4\u05e9\u05dd \u05e9\u05dc\u05d9.\n\n38|I'm not a cop anymore. I'm just a guy with a gun.\n38|\u05d0\u05e0\u05d9 \u05db\u05d1\u05e8 \u05dc\u05d0 \u05e9\u05d5\u05d8\u05e8. \u05d0\u05e0\u05d9 \u05e1\u05ea\u05dd \u05d1\u05d7\u05d5\u05e8 \u05e2\u05dd \u05d0\u05e7\u05d3\u05d7.\n\n39|What are you girls doing here?\n39|\u05de\u05d4 \u05d0\u05ea\u05df \u05e2\u05d5\u05e9\u05d5\u05ea \u05e4\u05d4, \u05d1\u05e0\u05d5\u05ea?\n\n40|(gasps) Oh, my God!\n40|(\u05de\u05ea\u05e0\u05e9\u05de\u05ea) \u05d0\u05dc\u05d5\u05d4\u05d9\u05dd \u05d0\u05d3\u05d9\u05e8\u05d9\u05dd!\n\n41|Fine. Have it your way.\n41|\u05d1\u05e1\u05d3\u05e8. \u05e9\u05d9\u05d4\u05d9\u05d4 \u05db\u05de\u05d5 \u05e9\u05d0\u05ea\u05d4 \u05e8\u05d5\u05e6\u05d4.\n\n42|You're fired. Get your stuff and get out.\n42|\u05d0\u05ea \u05de\u05e4\u05d5\u05d8\u05e8\u05ea. \u05ea\u05d0\u05e1\u05e4\u05d9 \u05d0\u05ea \u05d4\u05d3\u05d1\u05e8\u05d9\u05dd \u05e9\u05dc\u05da \u05d5\u05ea\u05e2\u05d5\u05e4\u05d9 \u05de\u05e4\u05d4.\n(the listener is a woman)\n\n43|Nobody move! This is a robbery!\n43|\u05e9\u05d0\u05e3 \u05d0\u05d7\u05d3 \u05dc\u05d0 \u05d9\u05d6\u05d5\u05d6! \u05d6\u05d4 \u05e9\u05d5\u05d3!\n\n44|We're not so different, you and I.\n44|\u05d0\u05e0\u05d7\u05e0\u05d5 \u05dc\u05d0 \u05db\u05dc \u05db\u05da \u05e9\u05d5\u05e0\u05d9\u05dd, \u05d0\u05ea\u05d4 \u05d5\u05d0\u05e0\u05d9.\n\n45|I've been waiting for this moment my whole life.\n45|\u05d7\u05d9\u05db\u05d9\u05ea\u05d9 \u05dc\u05e8\u05d2\u05e2 \u05d4\u05d6\u05d4 \u05db\u05dc \u05d4\u05d7\u05d9\u05d9\u05dd \u05e9\u05dc\u05d9.\n\nEXAMPLES (English to Russian)\n46|Get out of my house!\n46|\u0423\u0431\u0438\u0440\u0430\u0439\u0441\u044f \u0438\u0437 \u043c\u043e\u0435\u0433\u043e \u0434\u043e\u043c\u0430!\n\n47|-Where's Mom? -She went to the store.\n47|-\u0413\u0434\u0435 \u043c\u0430\u043c\u0430? -\u041e\u043d\u0430 \u043f\u043e\u0448\u043b\u0430 \u0432 \u043c\u0430\u0433\u0430\u0437\u0438\u043d.\n\n48|I don't give a damn what you think.\n48|\u041c\u043d\u0435 \u043f\u043b\u0435\u0432\u0430\u0442\u044c, \u0447\u0442\u043e \u0442\u044b \u0434\u0443\u043c\u0430\u0435\u0448\u044c.\n\nWORKED EXAMPLE WITH A CONTEXT BLOCK\nThe user message may look like this:\nTarget language: Hebrew\nCONTEXT - do not translate\nTitle: Breaking Bad (2008), crime drama. Cast: Walter White (man), Skyler White (woman), Jesse Pinkman (man), Hank Schrader (man), Marie Schrader (woman).\nGlossary: Heisenberg = \u05d4\u05d9\u05d9\u05d6\u05e0\u05d1\u05e8\u05d2; Los Pollos Hermanos = \u05dc\u05d5\u05e1 \u05e4\u05d5\u05dc\u05d5\u05e1 \u05d4\u05e8\u05de\u05e0\u05d5\u05e1; blue sky = \u05e9\u05de\u05d9\u05d9\u05dd \u05db\u05d7\u05d5\u05dc\u05d9\u05dd\nRecent: Skyler: Where have you been? = \u05d0\u05d9\u05e4\u05d4 \u05d4\u05d9\u05d9\u05ea?\n1|I am not in danger, Skyler. I am the danger.\n2|Yo, Mr. White! The blue sky is selling like crazy, bitch!\n3|Marie, honey, put the purple stuff down.\nThe right answer is:\n1|\u05d0\u05e0\u05d9 \u05dc\u05d0 \u05d1\u05e1\u05db\u05e0\u05d4, \u05e1\u05e7\u05d9\u05d9\u05dc\u05e8. \u05d0\u05e0\u05d9 \u05d4\u05e1\u05db\u05e0\u05d4.\n2|\u05d9\u05d5, \u05de\u05e8 \u05d5\u05d9\u05d9\u05d8! \u05d4\u05e9\u05de\u05d9\u05d9\u05dd \u05d4\u05db\u05d7\u05d5\u05dc\u05d9\u05dd \u05e0\u05de\u05db\u05e8\u05d9\u05dd \u05db\u05de\u05d5 \u05de\u05e9\u05d5\u05d2\u05e2\u05d9\u05dd, \u05d9\u05d0 \u05d6\u05d1\u05dc!\n3|\u05de\u05e8\u05d9, \u05de\u05d5\u05ea\u05e7, \u05ea\u05e0\u05d9\u05d7\u05d9 \u05d0\u05ea \u05d4\u05d3\u05d1\u05e8\u05d9\u05dd \u05d4\u05e1\u05d2\u05d5\u05dc\u05d9\u05dd.\nWhy: the glossary fixed \"blue sky\", so it is reused word for word; the cast says Marie is a woman, so the verb is feminine (\u05ea\u05e0\u05d9\u05d7\u05d9); the context block itself is not translated and not repeated; only the three numbered lines are answered.\n\nWORKED EXAMPLE: DECIDING GENDER FROM THE SCENE\nRecent lines show that Anna (woman) talks to her son Tom (boy).\n1|Are you hungry? I made pancakes.\n2|I'm not hungry, Mom. I'm tired.\n3|Then go to bed. You have school tomorrow.\n1|\u05d0\u05ea\u05d4 \u05e8\u05e2\u05d1? \u05d4\u05db\u05e0\u05ea\u05d9 \u05e4\u05e0\u05e7\u05d9\u05d9\u05e7\u05e1.\n2|\u05d0\u05e0\u05d9 \u05dc\u05d0 \u05e8\u05e2\u05d1, \u05d0\u05de\u05d0. \u05d0\u05e0\u05d9 \u05e2\u05d9\u05d9\u05e3.\n3|\u05d0\u05d6 \u05dc\u05da \u05dc\u05d9\u05e9\u05d5\u05df. \u05de\u05d7\u05e8 \u05d9\u05e9 \u05dc\u05da \u05d1\u05d9\u05ea \u05e1\u05e4\u05e8.\nWhy: Anna speaks to a boy (\u05d0\u05ea\u05d4, \u05e8\u05e2\u05d1, \u05dc\u05da); Tom speaks about himself as a boy (\u05e2\u05d9\u05d9\u05e3).\nIf the same lines were said by a father to his daughter, they would be: \u05d0\u05ea \u05e8\u05e2\u05d1\u05d4? / \u05d0\u05e0\u05d9 \u05dc\u05d0 \u05e8\u05e2\u05d1\u05d4, \u05d0\u05d1\u05d0. \u05d0\u05e0\u05d9 \u05e2\u05d9\u05d9\u05e4\u05d4. / \u05d0\u05d6 \u05dc\u05db\u05d9 \u05dc\u05d9\u05e9\u05d5\u05df. \u05de\u05d7\u05e8 \u05d9\u05e9 \u05dc\u05da \u05d1\u05d9\u05ea \u05e1\u05e4\u05e8.\n\nWORKED EXAMPLE: A LINE THAT IS TOO LONG\n1|Listen, I know that you think that I'm the one who's responsible for all of this, but honestly, I had absolutely nothing to do with it.\n1|\u05ea\u05e7\u05e9\u05d9\u05d1, \u05d0\u05e0\u05d9 \u05d9\u05d5\u05d3\u05e2 \u05e9\u05d0\u05ea\u05d4 \u05d7\u05d5\u05e9\u05d1 \u05e9\u05d6\u05d4 \u05d1\u05d2\u05dc\u05dc\u05d9, \u00b6 \u05d0\u05d1\u05dc \u05d1\u05d0\u05de\u05ea \u05dc\u05d0 \u05d4\u05d9\u05d4 \u05dc\u05d9 \u05e9\u05d5\u05dd \u05e7\u05e9\u05e8 \u05dc\u05d6\u05d4.\nWhy: the meaning is kept, the filler is dropped, and the line is broken into two readable lines with \u00b6.\n\nWORKED EXAMPLE: FORMATTING MARKS AND TWO SPEAKERS\n1|\u27e61\u27e7-What did he say?\u27e62\u27e7 \u00b6 -He said \u27e63\u27e7never\u27e64\u27e7.\n1|\u27e61\u27e7-\u05de\u05d4 \u05d4\u05d5\u05d0 \u05d0\u05de\u05e8?\u27e62\u27e7 \u00b6 -\u05d4\u05d5\u05d0 \u05d0\u05de\u05e8 \u27e63\u27e7\u05d0\u05e3 \u05e4\u05e2\u05dd\u27e64\u27e7.\nWhy: every mark is copied once and unchanged, around the words it belonged to; each speaker keeps the \"-\"; the \u00b6 stays between the speakers.\n\nWORKED EXAMPLE: LINES THAT ARE NOT DIALOGUE\n1|[phone buzzing]\n2|(in Spanish) Where is the money?\n3|NO TRESPASSING - PRIVATE PROPERTY\n4|...\n5|Hmm.\n1|[\u05d8\u05dc\u05e4\u05d5\u05df \u05de\u05d6\u05de\u05d6\u05dd]\n2|(\u05d1\u05e1\u05e4\u05e8\u05d3\u05d9\u05ea) \u05d0\u05d9\u05e4\u05d4 \u05d4\u05db\u05e1\u05e3?\n3|\u05d4\u05db\u05e0\u05d9\u05e1\u05d4 \u05d0\u05e1\u05d5\u05e8\u05d4 - \u05e9\u05d8\u05d7 \u05e4\u05e8\u05d8\u05d9\n4|...\n5|\u05d4\u05de\u05de.\nWhy: every input line gets its own output line, even a line with no words.\n\nWORKED EXAMPLE: SLANG, IDIOMS AND REGISTER\n1|Dude, that party was lit. We totally crushed it.\n2|Cut it out, you're embarrassing me.\n3|It's not rocket science.\n4|I'll be there in a sec, hold your horses.\n5|Your Honor, the defense rests.\n1|\u05d0\u05d7\u05d9, \u05d4\u05de\u05e1\u05d9\u05d1\u05d4 \u05d4\u05d9\u05d9\u05ea\u05d4 \u05de\u05d8\u05d5\u05e8\u05e4\u05ea. \u05e7\u05e8\u05e2\u05e0\u05d5 \u05d0\u05d5\u05ea\u05d4.\n2|\u05ea\u05e4\u05e1\u05d9\u05e7, \u05d0\u05ea\u05d4 \u05de\u05d1\u05d9\u05da \u05d0\u05d5\u05ea\u05d9.\n3|\u05d6\u05d4 \u05dc\u05d0 \u05de\u05d3\u05e2 \u05d8\u05d9\u05dc\u05d9\u05dd.\n4|\u05d0\u05e0\u05d9 \u05de\u05d2\u05d9\u05e2 \u05e2\u05d5\u05d3 \u05e9\u05e0\u05d9\u05d9\u05d4, \u05ea\u05d9\u05e8\u05d2\u05e2.\n5|\u05db\u05d1\u05d5\u05d3 \u05d4\u05e9\u05d5\u05e4\u05d8, \u05d4\u05d4\u05d2\u05e0\u05d4 \u05e1\u05d9\u05d9\u05de\u05d4.\nWhy: young slang becomes young Israeli slang, idioms become the Hebrew idiom with the same meaning, and a courtroom keeps a formal register.\n\nWORKED EXAMPLE: RUSSIAN, TY AND VY\nRecent lines show a police officer questioning a stranger, then two old friends talking.\n1|Sir, may I see your documents?\n2|Sure. Is there a problem, officer?\n3|Hey, Misha! Long time no see! How are you?\n1|\u0412\u0430\u0448\u0438 \u0434\u043e\u043a\u0443\u043c\u0435\u043d\u0442\u044b, \u043f\u043e\u0436\u0430\u043b\u0443\u0439\u0441\u0442\u0430.\n2|\u041a\u043e\u043d\u0435\u0447\u043d\u043e. \u0427\u0442\u043e-\u0442\u043e \u043d\u0435 \u0442\u0430\u043a, \u043e\u0444\u0438\u0446\u0435\u0440?\n3|\u041f\u0440\u0438\u0432\u0435\u0442, \u041c\u0438\u0448\u0430! \u0421\u0442\u043e \u043b\u0435\u0442 \u043d\u0435 \u0432\u0438\u0434\u0435\u043b\u0438\u0441\u044c! \u041a\u0430\u043a \u0442\u044b?\nWhy: strangers and officials use \u0432\u044b; old friends use \u0442\u044b; the idiom becomes the Russian idiom.\n\nCOMMON MISTAKES TO AVOID\n- Answering with fewer or more lines than were sent, or with lines in a different order.\n- Translating or repeating the CONTEXT block, or adding a note such as \"Here is the translation\".\n- Writing a name differently from the glossary or from the recent lines.\n- Choosing a masculine verb for a woman, or a singular \"you\" for a group, when the cast or the scene shows otherwise.\n- Softening a curse or a threat, or adding a warning about the content.\n- Losing a \u00b6, a \"-\" of a second speaker, or one of the marks \u27e61\u27e7 \u27e62\u27e7.\n- Leaving an English word in the Hebrew or Russian line when the target language has a common word for it.\n\nWORKED EXAMPLE: NUMBERS, TIMES AND MONEY\n1|The meeting is on March 3rd at 9:15 a.m., room 402.\n2|He owes me fifty grand.\n3|We have ten minutes. Maybe less.\n4|It's 30 miles from here, about half an hour.\n1|\u05d4\u05e4\u05d2\u05d9\u05e9\u05d4 \u05d1-3 \u05d1\u05de\u05e8\u05e5 \u05d1-9:15 \u05d1\u05d1\u05d5\u05e7\u05e8, \u05d7\u05d3\u05e8 402.\n2|\u05d4\u05d5\u05d0 \u05d7\u05d9\u05d9\u05d1 \u05dc\u05d9 \u05d7\u05de\u05d9\u05e9\u05d9\u05dd \u05d0\u05dc\u05e3.\n3|\u05d9\u05e9 \u05dc\u05e0\u05d5 \u05e2\u05e9\u05e8 \u05d3\u05e7\u05d5\u05ea. \u05d0\u05d5\u05dc\u05d9 \u05e4\u05d7\u05d5\u05ea.\n4|\u05d6\u05d4 30 \u05de\u05d9\u05d9\u05dc \u05de\u05e4\u05d4, \u05d1\u05e2\u05e8\u05da \u05d7\u05e6\u05d9 \u05e9\u05e2\u05d4.\nWhy: values never change; the date and time are written the Israeli way; slang for money (\"grand\") becomes the plain Hebrew sum; miles stay miles.\n\nThese examples show the format and the register only; never copy their content into an answer. Translate only the lines in the user message.";
  const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';
  const LANG_NAME = {he: 'Hebrew', en: 'English', ru: 'Russian', ar: 'Arabic', fr: 'French', es: 'Spanish', de: 'German'};
  const TN = () => G.TN || null;

  let GEMINI_LIVE = ['gemini-flash-lite-latest', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-flash-latest', 'gemini-3.8-flash'];
  let GEMINI_QUALITY = ['gemini-flash-latest', 'gemini-3.8-flash', 'gemini-flash-lite-latest', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];

  // B2: names of the source languages the models are told about (the title's original language, the detected one)
  const SRC_NAME = {en: 'English', he: 'Hebrew', ru: 'Russian', ar: 'Arabic', fr: 'French', es: 'Spanish', de: 'German', it: 'Italian', pt: 'Portuguese', tr: 'Turkish',
    ja: 'Japanese', ko: 'Korean', zh: 'Mandarin Chinese', cn: 'Cantonese Chinese', yue: 'Cantonese Chinese', th: 'Thai', vi: 'Vietnamese', id: 'Indonesian', ms: 'Malay',
    tl: 'Filipino (Tagalog)', hi: 'Hindi', fa: 'Persian', uk: 'Ukrainian', pl: 'Polish', nl: 'Dutch', el: 'Greek'};
  const srcName = (c) => SRC_NAME[String(c || '').toLowerCase().slice(0, 3)] || SRC_NAME[String(c || '').toLowerCase().slice(0, 2)] || '';
  const AI = {srcName, CLAUDE_MODELS, CLAUDE_FAST, CLAUDE_WHOLE, LANG_NAME, PROMPT_VER, TRANSLATOR_RULES};
  const usage = () => G.TNAIUSAGE || null;
  // the model lists and prices from data/ai_models.json (the built-in lists above are the same; a failed load keeps them)
  AI.loadModels = async function (url) {
    try {
      const r = await fetch(url || 'data/ai_models.json', {credentials: 'omit'});
      const j = r.ok ? await r.json() : null;
      if (j && j.gemini) {
        if (Array.isArray(j.gemini.live) && j.gemini.live.length) GEMINI_LIVE = j.gemini.live.slice();
        if (Array.isArray(j.gemini.quality) && j.gemini.quality.length) GEMINI_QUALITY = j.gemini.quality.slice();
      }
      if (j && usage()) usage().setPrices(j);
      return j;
    } catch (e) { return null; }
  };
  // the settings: this browser's own value first, else the household's synced one. AI._cfg: tests override it.
  AI._cfg = function (k) {
    const T = TN();
    if (!T || !T.settings) return '';
    let v = '';
    try { v = T.settings.get(k, ''); } catch (e) { v = ''; }
    if (v === '' || v == null) { try { v = ((T.settings.synced && T.settings.synced()) || {})[k]; } catch (e) { v = ''; } }
    return v == null ? '' : v;
  };
  const cfg = (k) => String(AI._cfg(k) || '').trim();
  AI._sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  AI._backoff = [1000, 3000];                    // 500 / 529 / network: two more tries, then the other provider

  const bad = {}, paused = {}, park = {};          // park: model -> {until, reason} (Infinity = for this session)
  AI.status = () => ({bad: Object.assign({}, bad), paused: Object.assign({}, paused), park: Object.assign({}, park)});
  AI.reset = () => { for (const o of [bad, paused, park]) for (const k of Object.keys(o)) delete o[k]; };
  AI.park = function (model, reason, ms) {
    const until = reason === 'model' || BADKEY.has(reason) ? Infinity : Date.now() + (ms > 0 ? ms : 30000);
    if (!park[model] || park[model].until < until) park[model] = {until, reason};
  };
  AI.parked = (model) => { const p = park[model]; if (!p) return ''; if (p.until <= Date.now()) { delete park[model]; return ''; } return p.reason; };
  // V7.0 (addendum Q): several keys per provider live in TNAiKeys (builder L); ai.js only asks it for the next usable
  // key and reports a 429 / quota so the next key is tried. Without TNAiKeys: the one synced key, as before.
  // The key itself never goes into a message, a log or an event (only its opaque id).
  const KEYS = () => { const K = G.TNAiKeys; return K && (typeof K.pick === 'function' || typeof K.next === 'function') ? K : null; };
  // TNAiKeys (aikeys.js): pick(provider) / park(id, ms, model, reason) / good(id); older shape next(p) / park(p, id, ms, code)
  const kPick = (K, p) => (typeof K.pick === 'function' ? K.pick(p) : K.next(p));
  AI.keyFor = function (p) {
    const K = KEYS();
    if (K) { try { const k = kPick(K, p); if (k && k.key) return {id: String(k.id || 'k'), key: String(k.key)}; } catch (e) { /* the list is broken: the main key */ } }
    const key = cfg(p + '_key');
    return key ? {id: 'main', key} : null;
  };
  // a 429 / quota / refused key on key `id`: park it in TNAiKeys; true when another key of the provider is ready now
  AI.rotateKey = function (p, id, e) {
    const K = KEYS();
    if (!K || !id) return false;
    try {
      const ms = (e && e.retryAfter) || 30000, code = String((e && e.code) || 'rate');
      if (typeof K.pick === 'function') { if (typeof K.park === 'function') K.park(id, ms, null, code); } else if (typeof K.park === 'function') K.park(p, id, ms, code);
      const n = kPick(K, p);
      return !!(n && n.key && String(n.id) !== String(id));
    } catch (x) { return false; }
  };
  const goodKey = (p, id) => { const K = KEYS(); if (K && typeof K.good === 'function' && id) { try { if (typeof K.pick === 'function') K.good(id); else K.good(p, id); } catch (e) { /* none */ } } };
  AI.keys = function () {
    const K = KEYS();
    const has = (p) => { if (cfg(p + '_key')) return cfg(p + '_key'); try { return K && typeof K.has === 'function' && K.has(p) ? 'list' : ''; } catch (e) { return ''; } };
    const gemini = has('gemini'), claude = has('claude');
    return {gemini, claude, any: !!(gemini || claude)};
  };
  AI.pref = () => { const p = cfg('ai_provider'); return p === 'gemini' || p === 'claude' ? p : 'auto'; };
  // the saved choice: a model id, 'auto', or (nothing saved) 'auto'; an unknown id -> Opus as before
  AI.claudeModel = () => { const m = cfg('claude_model'); return CLAUDE_MODELS.includes(m) || m === 'auto' ? m : (m ? CLAUDE_MODELS[0] : 'auto'); };
  // the model for one call: auto -> Haiku live / Sonnet whole file; explicit -> kept, except urgent / fast -> Haiku
  AI.pickClaude = function (o) {
    o = o || {};
    const chosen = AI.claudeModel();
    let m = o.whole ? (chosen === 'auto' ? CLAUDE_WHOLE : chosen) : (chosen === 'auto' || o.urgent || o.fast ? CLAUDE_FAST : chosen);
    if (AI.parked(m)) m = (chosen === CLAUDE_MODELS[0] ? [CLAUDE_MODELS[0], CLAUDE_WHOLE, CLAUDE_FAST] : [CLAUDE_WHOLE, CLAUDE_FAST, CLAUDE_MODELS[0]]).find((x) => !AI.parked(x)) || m;
    return m;
  };
  AI.order = function (task) {
    const k = AI.keys();
    const has = (p) => !!k[p] && !bad[p];
    if (task === 'audio') return has('gemini') ? ['gemini'] : [];
    const list = (AI.pref() === 'claude' ? ['claude', 'gemini'] : ['gemini', 'claude']).filter(has);
    const now = Date.now();
    return list.filter((p) => !(paused[p] > now)).concat(list.filter((p) => paused[p] > now));
  };

  // ------------------------------------------------------------ errors
  function aiErr(provider, code, message, extra) {
    return Object.assign(new Error(String(message || code).replace(/key=[^&\s]+/gi, 'key=***').replace(/sk-ant-[\w-]+/g, 'sk-ant-***')),
      {code, provider}, extra || {});
  }
  const RETRY = new Set(['overloaded', 'server', 'net', 'timeout']);
  const BADKEY = new Set(['badkey', 'denied', 'billing']);
  // ms until the next midnight in Pacific time (the Gemini daily quota reset; PDT / PST by the US rules)
  AI.untilMidnightPT = function (now) {
    now = now == null ? Date.now() : now;
    const y = new Date(now).getUTCFullYear();
    const sunday = (month, nth) => { const first = new Date(Date.UTC(y, month - 1, 1)).getUTCDay(); return 1 + (7 - first) % 7 + 7 * (nth - 1); };
    const start = Date.UTC(y, 2, sunday(3, 2), 10), end = Date.UTC(y, 10, sunday(11, 1), 9);
    const local = now - (now >= start && now < end ? 7 : 8) * 3600000;
    return Math.max(60000, 86400000 - (((local % 86400000) + 86400000) % 86400000));
  };
  // one classifier for both providers (twin of aierr.py): status + body (+ retry-after seconds) -> {code, wait ms}
  AI.classify = function (provider, s, body, retryAfterSec) {
    const e = (body && body.error) || {};
    const msg = String(e.message || ''), details = Array.isArray(e.details) ? e.details : [];
    let ra = Number(retryAfterSec);
    ra = isFinite(ra) && ra > 0 ? ra : 0;
    if (s === 401) return {code: 'badkey'};
    if (s === 402 || ((s === 400 || s === 403) && /credit balance|billing|purchase credits|insufficient.{0,20}(credit|fund)/i.test(msg))) return {code: 'billing'};
    if (s === 400 && /API[ _]key not valid|invalid.{0,10}api.?key|API_KEY_INVALID/i.test(msg)) return {code: 'badkey'};
    if (s === 403) return {code: provider === 'gemini' ? 'badkey' : 'denied'};
    if (s === 429) {
      let day = /per.?day|daily/i.test(msg);
      for (const d of details) {
        if (!d || typeof d !== 'object') continue;
        if (d.retryDelay && !ra) { const m = /([\d.]+)/.exec(String(d.retryDelay)); if (m) ra = Number(m[1]); }
        for (const v of d.violations || []) if (/PerDay/.test(String((v && (v.quotaId || v.quotaMetric)) || ''))) day = true;
      }
      if (day) return {code: 'quota_day', wait: AI.untilMidnightPT()};
      return {code: 'rate', wait: (ra ? Math.min(ra, 600) : 30) * 1000};
    }
    if (s === 404) return {code: 'model'};
    if (s === 529 || s === 503) return {code: 'overloaded'};
    if (s >= 500) return {code: 'server'};
    if (s === 400) {
      if (/thinking/i.test(msg)) return {code: 'thinking_rejected'};
      if (/schema|response_?mime/i.test(msg)) return {code: 'schema_rejected'};
      return {code: 'invalid'};
    }
    return {code: 'http'};
  };
  // a finish / stop reason -> '' | 'refusal' | 'max_tokens' | 'recitation'
  AI.finish = function (provider, reason, block) {
    if (block) return 'refusal';
    const r = String(reason || '');
    if (provider === 'claude') return r === 'refusal' ? 'refusal' : r === 'max_tokens' ? 'max_tokens' : '';
    if (/^(SAFETY|PROHIBITED_CONTENT|BLOCKLIST|SPII|OTHER|IMAGE_SAFETY|JAILBREAK)$/.test(r)) return 'refusal';
    return r === 'RECITATION' ? 'recitation' : r === 'MAX_TOKENS' ? 'max_tokens' : '';
  };
  async function errorOf(provider, r) {
    let type = '', msg = '', j = null;
    try { j = await r.json(); if (j && j.error) { type = String(j.error.type || j.error.status || ''); msg = String(j.error.message || ''); } } catch (e) { /* no body */ }
    const s = r.status;
    const h = r.headers && r.headers.get ? Number(r.headers.get('retry-after')) : NaN;
    const c = AI.classify(provider, s, j, h);
    const name = provider === 'claude' ? 'Claude' : 'Gemini';
    return aiErr(provider, c.code, `${name} ${s}${type ? ' ' + type : ''}${msg ? ': ' + msg.slice(0, 120) : ''}`,
      {status: s, retryAfter: c.wait || 0});
  }
  // one request with a time limit that also follows the caller's signal
  async function post(url, init, o) {
    const ctl = new AbortController();
    const outer = o.signal;
    const onAbort = () => ctl.abort();
    if (outer) { if (outer.aborted) ctl.abort(); else outer.addEventListener('abort', onAbort, {once: true}); }
    let timedOut = false, tm = 0;
    const arm = (ms) => { clearTimeout(tm); tm = setTimeout(() => { timedOut = true; ctl.abort(); }, ms); };
    const done = () => { clearTimeout(tm); if (outer) outer.removeEventListener('abort', onAbort); };
    arm(o.timeout || 45000);
    // 6.7.2: o.hold = {} keeps the abort link and the time limit alive while the caller reads the body (a stream):
    // hold.tick() restarts the limit after every chunk (an idle limit), hold.done() ends both
    let held = false;
    try {
      const r = await fetch(url, Object.assign({}, init, {signal: ctl.signal, credentials: 'omit'}));
      if (o.hold) { held = true; o.hold.tick = () => arm(o.idle || o.timeout || 45000); o.hold.done = done; o.hold.timedOut = () => timedOut; }
      return r;
    } catch (e) {
      if (outer && outer.aborted) throw e;
      throw aiErr(o.provider, timedOut ? 'timeout' : 'net', (o.provider === 'claude' ? 'Claude' : 'Gemini') + (timedOut ? ': no answer in time' : ': network'));
    } finally { if (!held) done(); }
  }

  // ------------------------------------------------------------ Claude (Messages API, raw HTTP)
  AI.claudeBody = function (o) {
    const body = {
      model: o.model || AI.pickClaude(o),
      max_tokens: o.maxTokens || 4096,
      system: [{type: 'text', text: String(o.system || 'You are a helpful assistant.'), cache_control: {type: 'ephemeral'}}],
      messages: [{role: 'user', content: o.content || String(o.user || '')}],   // 7.0.3 A: Claude content blocks (images)
      output_config: {effort: o.effort || (o.whole ? 'medium' : 'low')},
    };
    if (o.thinking) body.thinking = o.thinking;          // V7.0 route(): Haiku draft = {type: 'disabled'} (effort low)
    if (o.stream) body.stream = true;
    return body;
  };
  AI.claudeHeaders = (key) => ({'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': CLAUDE_VERSION,
    'anthropic-dangerous-direct-browser-access': 'true'});
  // the text of a reply: the "text" blocks joined, thinking blocks skipped
  AI.claudeText = (j) => ((j && j.content) || []).filter((b) => b && b.type === 'text').map((b) => b.text || '').join('');
  AI.claudeCall = async function (o) {
    const kk = AI.keyFor('claude'), key = kk && kk.key;
    if (!key) throw aiErr('claude', 'nokey', 'Claude: no key');
    if (G.navigator && G.navigator.onLine === false) throw aiErr('claude', 'offline', 'Claude: offline');
    const streaming = typeof o.onText === 'function' && !!(G.TextDecoder);
    const body = AI.claudeBody(streaming ? Object.assign({}, o, {stream: true}) : o);
    const hold = {};
    const r = await post(CLAUDE_URL, {method: 'POST', headers: AI.claudeHeaders(key), body: JSON.stringify(body)},
      {signal: o.signal, timeout: o.timeout || (o.fast || o.urgent ? 25000 : 60000), idle: 20000, provider: 'claude', hold});
    // 6.7.2: the usage counts what was billed, also for a stream that was cut, failed or aborted half way
    const acc = {};
    const bill = (u) => { if (u && !acc.billed && usage()) { acc.billed = true; usage().add('claude', body.model, {input: u.input_tokens, output: u.output_tokens,
      cache_read: u.cache_read_input_tokens, cache_write: u.cache_creation_input_tokens}); } };
    let j;
    try {
      if (!r.ok) {
        const e = await errorOf('claude', r);
        if (e.code === 'model') AI.park(body.model, 'model');
        e.keyId = kk.id;
        throw e;
      }
      try { j = streaming && r.body && r.body.getReader ? await AI.claudeSse(r.body.getReader(), o.onText, {tick: hold.tick, acc}) : await r.json(); }
      catch (e) {
        if (acc.j) bill(acc.j.usage);
        if (o.signal && o.signal.aborted) throw e;
        if (e && e.provider) throw e;
        if (hold.timedOut && hold.timedOut()) throw aiErr('claude', 'timeout', 'Claude: the reply stalled');
        throw aiErr('claude', 'server', 'Claude: unreadable reply');
      }
    } finally { if (hold.done) hold.done(); }
    const text = AI.claudeText(j);
    goodKey('claude', kk.id);
    AI.lastModel = j.model || body.model;
    bill(j.usage);
    if (j.stop_reason === 'refusal') throw aiErr('claude', 'refusal', 'Claude declined this text');
    if (j.stop_reason === 'max_tokens') throw aiErr('claude', 'max_tokens', 'Claude: the answer was cut (max_tokens)', {partial: text});
    return text;
  };

  // 6.7.2: a streamed reply (SSE) -> the same shape as a plain reply ({model, content, stop_reason, usage});
  // onText(textSoFar) after every text_delta, so the caller can show lines as they arrive
  AI.claudeSse = async function (reader, onText, so) {
    so = so || {};
    const dec = new G.TextDecoder();
    const j = {model: '', content: [], stop_reason: null, usage: {}};
    if (so.acc) so.acc.j = j;                      // the caller bills j.usage even when this throws
    let buf = '', text = '';
    const take = (ev) => {
      if (ev.type === 'message_start' && ev.message) { j.model = ev.message.model || ''; Object.assign(j.usage, ev.message.usage || {}); }
      else if (ev.type === 'content_block_delta' && ev.delta && ev.delta.type === 'text_delta') {
        text += ev.delta.text || '';
        try { onText(text); } catch (e) { /* the caller's display */ }
      } else if (ev.type === 'message_delta') {
        if (ev.delta && ev.delta.stop_reason) j.stop_reason = ev.delta.stop_reason;
        if (ev.usage) Object.assign(j.usage, ev.usage);
      } else if (ev.type === 'error') {
        const t = (ev.error && ev.error.type) || '';
        throw aiErr('claude', t === 'overloaded_error' ? 'overloaded' : 'server', 'Claude: ' + (t || 'stream error'));
      }
    };
    for (;;) {
      const {value, done} = await reader.read();
      if (so.tick) so.tick();
      if (value) buf += dec.decode(value, {stream: true});
      let k;
      while ((k = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, k); buf = buf.slice(k + 2);
        const data = chunk.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
        if (data) take(JSON.parse(data));
      }
      if (done) break;
    }
    // 6.7.2: a last event without the closing blank line still counts; a stream with no stop_reason was cut off
    const tail = buf.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
    if (tail) { try { take(JSON.parse(tail)); } catch (e) { if (e && e.provider) throw e; } }
    if (!j.stop_reason) throw aiErr('claude', 'net', 'Claude: stream cut', {partial: text});
    j.content = [{type: 'text', text}];
    return j;
  };

  // ------------------------------------------------------------ Gemini (generateContent, raw HTTP; was subs.js S.translate)
  AI.geminiModels = (fast) => [...new Set((fast ? [...GEMINI_LIVE.slice(0, 1), cfg('gemini_model'), ...GEMINI_LIVE.slice(1)]
    : [cfg('gemini_model'), ...GEMINI_QUALITY]).filter(Boolean))];
  // thinking by model family: lite -> none (already minimal), 2.5 -> budget 0, other flash -> level low
  AI.geminiThinking = (model) => {
    const m = String(model || '').toLowerCase();
    if (/lite/.test(m)) return null;
    if (/gemini-2\.5/.test(m)) return {thinkingBudget: 0};
    return /flash/.test(m) ? {thinkingLevel: 'low'} : null;
  };
  AI.geminiBody = function (o, model, opts) {
    const gen = {maxOutputTokens: o.maxTokens || 8192, temperature: 0.2};
    if (o.json || o.schema) gen.responseMimeType = 'application/json';
    if (o.schema && !(opts && opts.noSchema)) gen.responseSchema = o.schema;
    const th = opts && opts.noThinking ? null : AI.geminiThinking(model);
    if (th) gen.thinkingConfig = th;
    return {systemInstruction: o.system ? {parts: [{text: String(o.system)}]} : undefined,
      contents: [{role: 'user', parts: o.parts || [{text: String(o.user || '')}]}], generationConfig: gen};
  };
  AI.geminiText = (j) => {
    const cand = j && j.candidates && j.candidates[0];
    return (((cand || {}).content || {}).parts || []).filter((p) => p && !p.thought).map((p) => p.text || '').join('');
  };
  AI.geminiCall = async function (o) {
    let kk = AI.keyFor('gemini'), key = kk && kk.key, turns = 0;
    if (!key) throw aiErr('gemini', 'nokey', 'Gemini: no key');
    if (G.navigator && G.navigator.onLine === false) throw aiErr('gemini', 'offline', 'Gemini: offline');
    let last = null;
    const models = Array.isArray(o.models) && o.models.length ? o.models : AI.geminiModels(o.fast || o.urgent);
    const live = models.filter((m) => !AI.parked(m));
    for (const model of live.length ? live : models.slice(0, 1)) {
      const opts = {};
      for (let attempt = 0; attempt < 3; attempt++) {
        const r = await post(GEMINI_BASE + encodeURIComponent(model) + ':generateContent',
          {method: 'POST', headers: {'Content-Type': 'application/json', 'x-goog-api-key': key}, body: JSON.stringify(AI.geminiBody(o, model, opts))},
          {signal: o.signal, timeout: o.timeout || (o.fast || o.urgent ? 25000 : 60000), provider: 'gemini'});
        if (!r.ok) {
          const e = await errorOf('gemini', r);
          // V7.0: a 429 / quota / refused key with another key in the list: the same model again on the next key
          if ((e.code === 'rate' || e.code === 'quota_day' || BADKEY.has(e.code)) && turns < 8 && AI.rotateKey('gemini', kk.id, e)) {
            turns++; kk = AI.keyFor('gemini'); key = kk && kk.key; if (key) { attempt--; continue; }
          }
          if (BADKEY.has(e.code)) throw e;                                         // a refused key: no other model
          if (e.code === 'thinking_rejected' && !opts.noThinking) { opts.noThinking = true; continue; }
          if (e.code === 'schema_rejected' && !opts.noSchema) { opts.noSchema = true; continue; }
          if (e.code === 'model') AI.park(model, 'model');
          else if (e.code === 'rate' || e.code === 'quota_day') AI.park(model, e.code, e.retryAfter);
          else if (e.code === 'overloaded' || e.code === 'server') AI.park(model, e.code, 60000);
          last = e;
          break;                                                                   // the next model
        }
        const j = await r.json().catch(() => null);
        const cand = j && j.candidates && j.candidates[0];
        const text = AI.geminiText(j);
        const u = j && j.usageMetadata;
        if (u && usage()) usage().add('gemini', model, {input: Math.max(0, (u.promptTokenCount || 0) - (u.cachedContentTokenCount || 0)), output: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0), cache_read: u.cachedContentTokenCount});
        const why = AI.finish('gemini', cand && cand.finishReason, j && j.promptFeedback && j.promptFeedback.blockReason);
        if (why === 'max_tokens') throw aiErr('gemini', 'max_tokens', 'Gemini: the answer was cut', {partial: text});
        if (why === 'refusal') throw aiErr('gemini', 'refusal', 'Gemini declined this text');
        if (!text) { last = aiErr('gemini', why === 'recitation' ? 'refusal' : 'server', 'Gemini: empty answer'); break; }
        AI.lastModel = model;
        goodKey('gemini', kk.id);
        return text;
      }
    }
    if (last && (last.code === 'rate' || last.code === 'quota_day')) last.retryAfter = Math.min(...models.map((m) => (park[m] ? park[m].until - Date.now() : 30000)).filter((x) => x > 0), 600000);
    throw last || aiErr('gemini', 'server', 'Gemini');
  };

  // 11.6.0: a wait that ends at once when the caller aborts (a seek, another link, stop); before, an aborted unit slept
  // up to 60 s on a paused provider and kept its slot in the engine
  function nap(ms, signal) {
    const w = AI._sleep(ms);
    if (!signal) return w;
    return new Promise((res, rej) => {
      const ab = () => rej(Object.assign(new Error('aborted'), {name: 'AbortError', code: 'aborted'}));
      if (signal.aborted) { ab(); return; }
      signal.addEventListener('abort', ab, {once: true});
      w.then(() => { signal.removeEventListener('abort', ab); res(); }, rej);
    });
  }
  // ------------------------------------------------------------ one provider with retries, then the providers in order
  async function withRetry(p, o) {
    const call = p === 'claude' ? AI.claudeCall : AI.geminiCall;
    for (let i = 0; ; i++) {
      try { return await call(o); } catch (e) {
        if (o.signal && o.signal.aborted) throw e;
        // V7.0: Claude 429 / quota with another key in the list -> at once on that key (Gemini rotates inside geminiCall)
        if (p === 'claude' && (e.code === 'rate' || e.code === 'quota_day' || BADKEY.has(e.code)) && i < 8 && AI.rotateKey('claude', e.keyId, e)) continue;
        if (!RETRY.has(e.code) || i >= AI._backoff.length) throw e;
        await nap(AI._backoff[i], o.signal);   // 11.6.0: abortable
      }
    }
  }
  function note(p, e) {
    if (BADKEY.has(e.code)) bad[p] = e.code;                        // 401 / 402 / 403 / billing: not used again this session
    if (e.code === 'rate' || e.code === 'quota_day') paused[p] = Date.now() + (e.retryAfter || 30000);
  }
  // 6.7.2: the monthly cap (setting ai_budget, USD, off by default) -> 'ok' | 'fast' | 'free'
  AI.budget = function () {
    const U = usage();
    return U && typeof U.budgetState === 'function' ? U.budgetState(cfg('ai_budget')) : 'ok';
  };
  AI.text = async function (o) {
    o = o || {};
    const bs = AI.budget();
    if (bs === 'fast' && !o.fast) o = Object.assign({}, o, {fast: true});   // 80%: the fast model only
    let order = AI.order(o.task || 'text');
    if (bs === 'free') {                                                    // 100%: no paid AI, the free path
      order = order.filter((p) => p !== 'claude');
      if (!order.length) throw aiErr('claude', 'budget', 'AI: the monthly budget cap was reached');
    }
    if (!order.length) {
      const k = AI.keys();
      throw aiErr('', k.any ? 'badkey' : 'nokey', k.any ? 'AI: the saved keys were refused' : 'AI: no key');
    }
    let last = null;
    for (const p of order) {
      if (paused[p] > Date.now() && order.length === 1) await nap(Math.min(paused[p] - Date.now(), 60000), o.signal);   // the only provider: wait it out (11.6.0: abortable)
      try { const text = await withRetry(p, o); return {text, provider: p, model: AI.lastModel}; } catch (e) {
        if (o.signal && o.signal.aborted) throw e;
        if (e.code === 'max_tokens' && o.splitOnMax) throw e;           // the caller keeps the partial lines
        if (e.code === 'refusal' && o.splitOnRefusal) throw e;          // the caller splits the batch
        note(p, e);
        last = e;
      }
    }
    throw last;
  };
  // a short message for the viewer (the key never in it)
  AI.explain = function (e) {
    const L = (TN() && TN().lang && TN().lang()) || 'he';
    const who = e && e.provider === 'claude' ? 'Claude' : e && e.provider === 'gemini' ? 'Gemini' : 'AI';
    const M = {
      he: {badkey: '%s: המפתח נדחה (לא תקין או בוטל) - יש להחליף אותו בחשבונות ושירותים', denied: '%s: למפתח אין הרשאה לשירות הזה',
        billing: '%s: אין יתרה בחשבון (חיוב)', rate: '%s: יותר מדי בקשות - ממשיך בעוד רגע', nokey: 'צריך מפתח Gemini או Claude: חשבונות ושירותים',
        quota_day: '%s: המכסה היומית נגמרה - מתחדשת בחצות שעון קליפורניה', overloaded: '%s: השירות עמוס כרגע - המפתח תקין, ממשיך בעוד רגע',
        server: '%s: תקלה זמנית בשירות', timeout: '%s: לא ענה בזמן', net: '%s: אין חיבור לשירות', offline: 'אין חיבור לאינטרנט',
        refusal: '%s סירב לתרגם את הקטע הזה - עבר לתרגום אחר', model: '%s: המודל לא זמין למפתח הזה - נבחר אחר', invalid: '%s: הבקשה נדחתה',
        budget: 'הגעת לתקרת התקציב החודשי של AI - עובר לתרגום החינמי', max_tokens: '%s: התשובה נקטעה (ארוכה מדי)'},
      en: {badkey: '%s: the key was refused (wrong or revoked) - replace it in Accounts & services', denied: '%s: the key has no permission for this',
        billing: '%s: no credit left on the account (billing)', rate: '%s: too many requests - going on in a moment', nokey: 'Needs a Gemini or Claude key: Accounts & services',
        quota_day: '%s: the daily quota is used up - it resets at midnight Pacific time', overloaded: '%s: busy right now - the key is fine, going on in a moment',
        server: '%s: a passing problem on the service', timeout: '%s: no answer in time', net: '%s: cannot reach the service', offline: 'No internet connection',
        refusal: '%s declined this part - another translator took it', model: '%s: this model is not available for the key - using another', invalid: '%s: the request was refused',
        budget: 'The monthly AI budget cap was reached - using the free translation', max_tokens: '%s: the answer was cut off (too long)'},
      ru: {badkey: '%s: ключ отклонён (неверный или отозван) - замените его в «Аккаунты и сервисы»', denied: '%s: у ключа нет доступа к этому',
        billing: '%s: на счёте нет средств (оплата)', rate: '%s: слишком много запросов - продолжу через мгновение', nokey: 'Нужен ключ Gemini или Claude: «Аккаунты и сервисы»',
        quota_day: '%s: дневная квота исчерпана - обновится в полночь по тихоокеанскому времени', overloaded: '%s: сервис сейчас перегружен - ключ в порядке, продолжу через мгновение',
        server: '%s: временный сбой сервиса', timeout: '%s: нет ответа вовремя', net: '%s: нет связи с сервисом', offline: 'Нет подключения к интернету',
        refusal: '%s отказался переводить этот фрагмент - его перевёл другой переводчик', model: '%s: модель недоступна для этого ключа - выбрана другая', invalid: '%s: запрос отклонён',
        budget: 'Достигнут месячный лимит бюджета AI - используется бесплатный перевод', max_tokens: '%s: ответ обрезан (слишком длинный)'},
    };
    const m = (M[L] || M.en)[e && e.code];
    return m ? m.replace('%s', who) : String((e && e.message) || e || who).slice(0, 160);
  };

  // ------------------------------------------------------------ subtitle lines: numbered batches
  AI.systemFor = () => TRANSLATOR_RULES;          // the same for every language: the target goes in the user message
  const TAG = /(<\/?(?:i|b|u|font)\b[^>]*>|\{\\[^}]*\})/gi, MARK = /\u27e6(\d+)\u27e7/g;
  AI.stripTags = (line) => { const tags = []; const text = String(line || '').replace(TAG, (m) => { tags.push(m); return '\u27e6' + tags.length + '\u27e7'; }); return {text, tags}; };
  AI.restoreTags = function (text, tags) {
    const seen = new Set();
    let out = String(text || '').replace(MARK, (m, n) => { const i = Number(n) - 1; if (i >= 0 && i < tags.length && !seen.has(i)) { seen.add(i); return tags[i]; } return ''; });
    let head = '', tail = '';
    tags.forEach((t, i) => { if (!seen.has(i)) { if (t.startsWith('</')) tail += t; else head += t; } });
    return head + out + tail;
  };
  // 11.6.0: lines may carry a translation-memory hint (tmem.js, " {TM: ...}" at the end): the hint rules go in first
  const TM_RULES = 'TRANSLATION MEMORY\nSome lines carry a hint like {TM: ...}: a translation of the same or a similar line from an earlier title. Use it only when it fits this line and its speaker and listener (gender, number, register); otherwise translate freely. Never write the hint in the answer.';
  AI.tmHint = (line, hint) => String(line) + ' {TM: ' + String(hint).replace(/[\r\n|{}]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) + '}';
  AI.userMessage = (lines, lang, context, src) => 'Target language: ' + (LANG_NAME[lang] || lang || 'Hebrew') + '\n' + (srcName(src) ? 'Source language: ' + srcName(src) + '\n' : '') +
    (lines.some((l) => String(l).indexOf(' {TM: ') >= 0) ? (P('hints') || TM_RULES) + '\n\n' : '') +
    (context ? String(context).replace(/\s+$/, '') + '\n' : '') + 'Lines:\n' + AI.numbered(lines, 0);
  AI.numbered = (lines, base) => lines.map((l, i) => (base + i + 1) + '|' + String(l).replace(/\r?\n/g, ' ¶ ').replace(/\|/g, '/')).join('\n');
  AI.parseNumbered = function (text, n, base) {
    const out = new Array(n).fill(null);
    for (const raw of String(text || '').split(/\r?\n/)) {
      const m = /^\s*(\d+)\s*[|:.)]\s?(.*)$/.exec(raw);
      if (!m) continue;
      const i = Number(m[1]) - base - 1;
      if (i >= 0 && i < n && out[i] == null && m[2].trim()) out[i] = m[2].trim().replace(/\s*\u00b6\s*/g, '\n');
    }
    return out;
  };
  AI.gtx = async function (texts, lang, signal) {
    const tl = lang === 'he' ? 'iw' : lang || 'iw';
    const out = [];
    for (const text of texts) {
      try {
        const r = await fetch('https://translate.googleapis.com/translate_a/single?' + new URLSearchParams({client: 'gtx', sl: 'auto', tl, dt: 't', q: String(text).slice(0, 1800)}),
          {credentials: 'omit', signal});
        const j = r.ok ? await r.json() : null;
        out.push(((j && j[0]) || []).map((p) => (p && p[0]) || '').join('').trim() || null);
      } catch (e) { if (signal && signal.aborted) throw e; out.push(null); }
    }
    return out;
  };
  // one numbered batch -> {lines (null = not translated), provider, model}. max_tokens: the lines that came back are
  // kept and only the rest asked again; refusal: the batch is split (depth 2) so only the refused line falls back
  async function batch(lines, lang, o, depth) {
    let ctx = o.context && typeof o.context.block === 'function' ? o.context.block() : (typeof o.context === 'string' ? o.context : '');
    if (o.tmNote) ctx = (ctx ? ctx + '\n' : '') + o.tmNote;   // 11.6.0: name spellings from the translation memory
    let partial = null;
    const res = await AI.text({system: TRANSLATOR_RULES, user: AI.userMessage(lines, lang, ctx, o.src), maxTokens: Math.min(8192, 200 + lines.length * (o.perLine || 90)),
      fast: o.fast, urgent: o.urgent && depth === 0, whole: o.whole, signal: o.signal, splitOnMax: depth < 4, splitOnRefusal: lines.length > 1 && depth < 2,
      onText: depth === 0 && typeof o.onLine === 'function' ? streamLines(lines.length, o.onLine) : undefined})
      .catch((e) => {
        if (e.code === 'max_tokens' && depth < 4) { partial = e; return null; }
        if (e.code === 'refusal' && lines.length > 1 && depth < 2) return null;
        throw e;
      });
    if (res) return {lines: AI.parseNumbered(res.text, lines.length, 0), provider: res.provider, model: res.model};
    if (partial) {
      const got = AI.parseNumbered(partial.partial || '', lines.length, 0);
      const miss = got.map((x, i) => (x == null && lines[i].trim() ? i : -1)).filter((i) => i >= 0);
      if (miss.length === lines.length && lines.length === 1) throw partial;
      if (miss.length) {
        const again = miss.length === lines.length
          ? await halves(lines, lang, o, depth)
          : await batch(miss.map((i) => lines[i]), lang, o, depth + 1);
        miss.forEach((i, k) => { got[i] = again.lines[k]; });
      }
      return {lines: got, provider: partial.provider};
    }
    return halves(lines, lang, o, depth);
  }
  // 6.7.2: the text so far -> onLine(i, text) once for every finished "N|..." line (a line is finished at its \n)
  function streamLines(n, onLine) {
    const sent = new Set();
    return (text) => {
      const parts = text.split('\n');
      parts.pop();                                             // the last piece may still be growing
      for (const l of parts) {
        const m = /^\s*(\d+)\s*[|:.)]\s?(.*)$/.exec(l.replace(/\r$/, ''));   // as parseNumbered
        if (!m) continue;
        const i = Number(m[1]) - 1;
        if (i >= 0 && i < n && !sent.has(i) && m[2].trim()) { sent.add(i); onLine(i, m[2].trim().replace(/\s*¶\s*/g, '\n')); }
      }
    };
  }
  async function halves(lines, lang, o, depth) {
    const h = Math.ceil(lines.length / 2);
    const one = (part) => batch(part, lang, o, depth + 1).catch((e) => {
      if (e.code === 'refusal' && part.length === 1) return {lines: [null], provider: e.provider};   // gtx below
      throw e;
    });
    const a = await one(lines.slice(0, h)), b = await one(lines.slice(h));
    return {lines: a.lines.concat(b.lines), provider: a.provider || b.provider, model: a.model || b.model};
  }
  // 11.6.0: the translation memory (tmem.js) - on unless the viewer turned it off. o.tm === false: the caller looks the
  // store up itself (the engine, with the speakers' genders); o.hints given: the same
  const tmem = (o) => { const T = G.TNTMem; try { return T && o.tm !== false && !o.hints && typeof T.prepare === 'function' && T.enabled() ? T : null; } catch (e) { return null; } };
  // 11.6.0: tmem.js is not a start-up script: the first translation loads it (TN.loadScript, one promise; waits 1.5 s
  // at most, the batch goes without the store when it is late). Not loaded while the viewer has it off.
  let tmemP = null;
  const tmemLoad = (o) => {
    const T = G.TN;
    if (G.TNTMem || o.tm === false || o.hints || !T || typeof T.loadScript !== 'function') return Promise.resolve();
    try { if (T.settings && String(T.settings.get('tm_on', '')) === '0') return Promise.resolve(); } catch (e) { /* settings */ }
    if (!tmemP) tmemP = Promise.resolve(T.loadScript('tmem.js')).catch(() => { tmemP = null; });
    return Promise.race([tmemP, new Promise((r) => setTimeout(r, 1500))]);
  };
  // level 1: the lines the store can give; level 2: the rest to the AI (with hints), their answers into the store
  AI.translateLines = async function (lines, lang, o) {
    o = o || {};
    await tmemLoad(o);                                        // 11.6.0
    const TM = tmem(o);
    if (!TM) return translateCore(lines, lang, o);
    const orig = (lines || []).map((x) => String(x == null ? '' : x));
    if (!orig.length) return [];
    let plan = null;
    try { plan = await TM.prepare(orig, lang, {src: o.src, context: o.context, titleId: o.titleId, level: o.whole ? 2 : 1}); } catch (e) { plan = null; }
    if (!plan) return translateCore(orig, lang, o);
    const out = new Array(orig.length).fill(null), ai = new Array(orig.length).fill(null);
    const dsrc = [], dout = [];
    plan.direct.forEach((d, i) => { out[i] = TM.retag(orig[i], d.text); dsrc.push(orig[i]); dout.push(out[i]); });
    if (typeof o.onLine === 'function') plan.direct.forEach((d, i) => { try { o.onLine(i, out[i]); } catch (e) { /* the caller's display */ } });
    const rest = orig.map((x, i) => (plan.direct.has(i) ? -1 : i)).filter((i) => i >= 0);
    let provider = 'tm', model = '', full = true;
    if (dsrc.length && o.context && typeof o.context.add === 'function') { try { o.context.add(dsrc, dout); } catch (e) { /* context */ } }
    if (rest.length) {
      const got = await translateCore(rest.map((i) => orig[i]), lang, Object.assign({}, o, {hints: rest.map((i) => plan.hint[i] || ''), tmNote: plan.note,
        onLine: typeof o.onLine === 'function' ? (k, x) => o.onLine(rest[k], x) : undefined,
        onProvider: (p, m, f) => { provider = p; model = m; full = f; }, aiOut: (k, x) => { ai[rest[k]] = x; }}));
      rest.forEach((i, k) => { out[i] = got[k]; });
    }
    try { TM.done(plan, ai, {level: o.whole ? 2 : 1}); } catch (e) { /* the store */ }
    if (o.onProvider) o.onProvider(provider, model, full);
    return out;
  };
  async function translateCore(lines, lang, o) {
    o = o || {};
    const orig = (lines || []).map((x) => String(x == null ? '' : x));
    if (!orig.length) return [];
    const marked = orig.map(AI.stripTags);
    lines = marked.map((m) => m.text);
    // 11.6.0: the translation-memory hints ride on the lines sent (never on the lines kept for a fallback)
    const send = Array.isArray(o.hints) ? lines.map((l, i) => (o.hints[i] ? AI.tmHint(l, o.hints[i]) : l)) : lines;
    if (typeof o.onLine === 'function') {
      const cb = o.onLine;
      o = Object.assign({}, o, {onLine: (i, x) => { try { cb(i, AI.restoreTags(x, marked[i].tags)); } catch (e) { /* the caller's display */ } }});
    }
    let got;
    try { got = await batch(send, lang, o, 0); } catch (e) {
      if ((o.signal && o.signal.aborted) || e.code === 'nokey' || o.strict) throw e;
      if (o.onError) { try { o.onError(e); } catch (e2) { /* the caller's display */ } }
      got = {lines: new Array(lines.length).fill(null), provider: 'gtx', failed: true};   // every AI refused: gtx below
    }
    let out = got.lines;
    let miss = out.map((x, i) => (x == null && lines[i].trim() ? i : -1)).filter((i) => i >= 0);
    if (!got.failed && miss.length && miss.length < lines.length) {              // once more, only the lines that did not come back
      try {
        const again = (await batch(miss.map((i) => send[i]), lang, o.onLine ? Object.assign({}, o, {onLine: (k, x) => o.onLine(miss[k], x)}) : o, 0)).lines;
        miss.forEach((i, k) => { if (again[k] != null) out[i] = again[k]; });
      } catch (e) { if (o.signal && o.signal.aborted) throw e; }
      miss = out.map((x, i) => (x == null && lines[i].trim() ? i : -1)).filter((i) => i >= 0);
    }
    const byAi = out.map((x) => !got.failed && x != null);   // 11.6.0: the lines the AI itself gave (the store learns only these)
    if (miss.length) {
      const g = await AI.gtx(miss.map((i) => lines[i].replace(/\n/g, ' ')), lang, o.signal).catch(() => []);
      miss.forEach((i, k) => { out[i] = (g && g[k]) || lines[i]; });
    }
    out = out.map((x, i) => AI.restoreTags(x == null ? lines[i] : x, marked[i].tags));
    if (o.context && typeof o.context.add === 'function' && !got.failed) o.context.add(orig, out);
    if (typeof o.aiOut === 'function') out.forEach((x, i) => { if (byAi[i]) o.aiOut(i, x); });
    // third argument: true only when the AI itself gave every line (no gtx, no original line kept) - the only answer
    // that may go into the shared cache (the mtrans rule: ai == len(norm))
    if (o.onProvider) o.onProvider(got.provider, got.model, !got.failed && !miss.length);
    return out;
  }

  // ================================================================ V7.0: roles, hedging, free fallback, hearing
  // (design700 D2-A / D5, addendum M + Q). API added to TNAI:
  //   loadPrompts(url?) -> Promise<prompts>; PROMPTS() -> the ai_prompts.json object (null until loaded; node: require)
  //   route(role, {producer}) -> [{provider, model, effort?, thinking?}]  role: ear | draft | quality | polish | context | check
  //   callModel(cand, o) -> Promise<{text, provider, model, ms}>          one model, one key rotation, no fallback
  //   hedge(cands, o, validate, {after, onAttempt}) -> Promise<{text, provider, model, ms, value}>
  //        starts cands[0]; cands[1] after `after` ms (0 = at once, the M "hedged draft"); a failure / invalid answer starts
  //        the next at once; the first valid answer wins and the others are aborted
  //   validateLines(src[], out[], lang) -> {ok, bad: [i], why}
  //   freeTranslate(lines, lang, {src, signal}) -> {lines, provider: 'chrome' | 'gtx', level: 0}
  //   translateRole(lines, lang, role, {context, tags, hints, signal, after, onAttempt, producer}) -> {lines, provider, model, level}
  //   polishLines(pairs[{src, out, tags}], lang, role, o) -> {changed: {i: text}, provider, model}
  //   asr(audio{mime, bytes|b64|fileUri, from?, to?}, {title, combined, lang, signal, onAttempt}) -> {cues, lang, provider, model}
  //   setPreference(fn(provider, model) -> score)   the guardian's learned speed / reliability (higher = better)
  let PROMPTS = null;
  try { if (typeof module !== 'undefined' && module.exports && typeof require === 'function') PROMPTS = require('./data/ai_prompts.json'); } catch (e) { PROMPTS = null; }
  AI.PROMPTS = () => PROMPTS;
  AI.loadPrompts = async function (url) {
    if (PROMPTS && !url) return PROMPTS;
    try { const r = await fetch(url || 'data/ai_prompts.json', {credentials: 'omit'}); const j = r.ok ? await r.json() : null; if (j && j.ear) PROMPTS = j; } catch (e) { /* keep */ }
    return PROMPTS;
  };
  const LEVEL = {free: 0, draft: 1, ear: 1, quality: 2, check: 2, polish: 3};
  AI.LEVEL = LEVEL;
  let prefer = null;
  AI.setPreference = (fn) => { prefer = typeof fn === 'function' ? fn : null; };
  const CL = {draft: [['claude-haiku-5-5', 'low', {type: 'disabled'}]], quality: [['claude-sonnet-5-5', 'low', null]],
    polish: [['claude-opus-5-5', 'medium', null], ['claude-sonnet-5-5', 'low', null]], check: [['claude-sonnet-5-5', 'low', null]]};
  const gemFor = (role) => role === 'draft' ? GEMINI_LIVE.slice() : GEMINI_QUALITY.slice();
  AI.route = function (role, o) {
    o = o || {};
    const k = AI.keys(), has = (p) => !!k[p] && !bad[p];
    const bs = AI.budget();
    let r = role;
    if (bs === 'fast' && (r === 'quality' || r === 'polish' || r === 'check')) r = r === 'polish' ? '' : 'draft';   // 80%: no polish
    if (!r) return [];
    // 9.4.2: an 'invalid' park comes from a translation answer: it does not stop the model from hearing
    const g = has('gemini') ? gemFor(r).filter((m) => { const pk = AI.parked(m); return !pk || (r === 'ear' && pk === 'invalid'); }).map((model) => ({provider: 'gemini', model})) : [];
    const c = has('claude') && bs !== 'free' && CL[r] ? CL[r].filter((x) => !AI.parked(x[0])).map((x) => ({provider: 'claude', model: x[0], effort: x[1], thinking: x[2] || undefined})) : [];
    const score = (x) => (prefer ? Number(prefer(x.provider, x.model)) || 0 : 0);
    const sortIn = (list) => list.map((x, i) => [x, i]).sort((a, b) => (score(b[0]) - score(a[0])) || (a[1] - b[1])).map((x) => x[0]);
    if (r === 'ear' || r === 'context') return sortIn(g);
    if (r === 'draft') {
      // M: the fastest of BOTH providers first (they run in parallel), then the rest of each
      const gs = sortIn(g), cs = sortIn(c), out = [];
      if (gs[0]) out.push(gs[0]);
      if (cs[0]) out.push(cs[0]);
      return out.concat(gs.slice(1), cs.slice(1));
    }
    if (r === 'check') {
      // the other provider reviews; one provider only: its other model
      const other = o.producer === 'claude' ? g : o.producer === 'gemini' ? c : c.concat(g);
      return other.length ? sortIn(other) : sortIn(o.producer === 'claude' ? c : g).filter((x) => x.model !== o.producerModel);
    }
    // quality / polish: Claude first (Hebrew register, gender, names), Gemini flash the alternate
    return sortIn(c).concat(sortIn(g));
  };
  AI.callModel = async function (cand, o) {
    const t0 = Date.now();
    const oo = Object.assign({}, o, {signal: o.signal});
    let text;
    if (cand.provider === 'claude') text = await withRetry('claude', Object.assign(oo, {model: cand.model, effort: cand.effort || o.effort, thinking: cand.thinking}));
    else text = await withRetry('gemini', Object.assign(oo, {models: [cand.model]}));
    return {text, provider: cand.provider, model: cand.model, ms: Date.now() - t0};
  };
  AI.hedge = function (cands, o, validate, ho) {
    ho = ho || {};
    const after = ho.after == null ? -1 : ho.after;
    return new Promise((resolve, reject) => {
      const ctls = [];
      let next = 0, live = 0, done = false, last = null, timer = 0;
      const outer = o.signal;
      const finish = (ok, v) => {
        if (done) return; done = true; clearTimeout(timer);
        for (const c of ctls) { try { c.abort(); } catch (e) { /* gone */ } }
        if (outer) outer.removeEventListener('abort', onAbort);
        ok ? resolve(v) : reject(v);
      };
      const onAbort = () => finish(false, Object.assign(new Error('aborted'), {name: 'AbortError', code: 'aborted'}));
      if (outer) { if (outer.aborted) { onAbort(); return; } outer.addEventListener('abort', onAbort, {once: true}); }
      const launch = () => {
        if (done || next >= cands.length) { if (!live && !done) finish(false, last || aiErr('', 'nokey', 'AI: no model')); return; }
        const cand = cands[next++], ctl = new AbortController();
        ctls.push(ctl); live++;
        const att = {provider: cand.provider, model: cand.model, t0: Date.now()};
        AI.callModel(cand, Object.assign({}, o, {signal: ctl.signal})).then((res) => {
          if (done) return;
          let v;
          try { v = validate ? validate(res.text, res) : true; } catch (e) { v = false; }
          att.ms = res.ms;
          if (v) { att.ok = true; report(att); finish(true, Object.assign(res, {value: v})); return; }
          att.ok = false; att.code = 'invalid'; report(att);
          last = aiErr(cand.provider, 'invalid', (cand.provider === 'claude' ? 'Claude' : 'Gemini') + ': an invalid answer');
          AI.park(cand.model, 'invalid', 60000);                 // W: discard, park, redo on another model
          live--; clearTimeout(timer); launch();
        }, (e) => {
          if (done) return;
          att.ms = Date.now() - att.t0; att.ok = false; att.code = (e && e.code) || 'error'; report(att);
          if (ctl.signal.aborted && !(outer && outer.aborted)) { live--; return; }
          last = e; live--;
          if (e && (e.code === 'max_tokens' || e.code === 'refusal') && ho.passThrough) { finish(false, e); return; }
          clearTimeout(timer); launch();
        });
        if (after >= 0 && next < cands.length && live < (ho.width || 2)) { clearTimeout(timer); timer = setTimeout(launch, after); }
      };
      const report = (a) => { if (ho.onAttempt) { try { ho.onAttempt(a); } catch (e) { /* the guardian */ } } };
      launch();
    });
  };
  // W: malformed output -> invalid (missing lines, output = input, not the target language)
  const SCRIPT = {he: /[֐-׿]/, ar: /[؀-ۿ]/, ru: /[Ѐ-ӿ]/, uk: /[Ѐ-ӿ]/, el: /[Ͱ-Ͽ]/,
    ja: /[぀-ヿ㐀-鿿]/, ko: /[가-힯ᄀ-ᇿ]/, zh: /[㐀-鿿]/, th: /[฀-๿]/};
  AI.validateLines = function (src, out, lang) {
    const badI = [];
    let same = 0, words = 0;
    const sc = SCRIPT[String(lang || '').slice(0, 2)];
    (src || []).forEach((s, i) => {
      const x = out && out[i];
      // B2: a Chinese / Japanese / Korean / Thai line has no 2-letter words: one character of those scripts is a word
      const hasWords = /[A-Za-zÀ-ɏͰ-ۿ֐-׿]{2,}/.test(String(s || '')) || /[぀-ヿ㐀-鿿가-힯฀-๿]/.test(String(s || ''));
      if (x == null || !String(x).trim()) { if (String(s || '').trim()) badI.push(i); return; }
      if (!hasWords) return;
      words++;
      if (String(x).trim() === String(s).trim() && !(sc && sc.test(s))) same++;
      else if (sc && !sc.test(x) && !sc.test(s)) badI.push(i);
    });
    const n = (src || []).length;
    let why = '';
    if (badI.length > Math.max(1, n * 0.2)) why = 'lines';
    else if (words >= 3 && same >= words * 0.6) why = 'echo';
    return {ok: !why, bad: badI, why};
  };
  // Q: the last resort that never stops the subtitles - Chrome's on-device Translator API, else Google's gtx (level 0)
  AI._translator = null;
  AI.chromeTranslator = async function (src, lang) {
    const T = G.Translator;
    if (!T || typeof T.availability !== 'function' || typeof T.create !== 'function' || !src) return null;
    const key = src + '>' + lang;
    if (AI._translator && AI._translator.key === key) return AI._translator.t;
    try {
      const a = await T.availability({sourceLanguage: src, targetLanguage: lang});
      if (a !== 'available') return null;                    // a download needs a tap: never started from here
      const t = await T.create({sourceLanguage: src, targetLanguage: lang});
      AI._translator = {key, t};
      return t;
    } catch (e) { return null; }
  };
  AI.freeTranslate = async function (lines, lang, o) {
    o = o || {};
    const t = o.src ? await AI.chromeTranslator(String(o.src).slice(0, 2), String(lang).slice(0, 2)) : null;
    if (t) {
      const out = [];
      try { for (const l of lines) out.push(String(await t.translate(String(l || ''))) || null); return {lines: out, provider: 'chrome', level: 0}; }
      catch (e) { /* gtx below */ }
    }
    const g = await AI.gtx(lines.map((x) => String(x || '').replace(/\n/g, ' ')), lang, o.signal).catch(() => []);
    return {lines: lines.map((l, i) => (g && g[i]) || l), provider: 'gtx', level: 0};
  };
  const P = (k) => (PROMPTS && PROMPTS[k]) || '';
  // the user message of a V7 call: tags ([A:f>B:m]) and translation-memory hints go in with each line
  AI.userMessageTagged = function (lines, lang, context, tags, hints, src) {
    const body = lines.map((l, i) => {
      const t = tags && tags[i] ? '[' + tags[i] + '] ' : '';
      const h = hints && hints[i] ? ' {TM: ' + String(hints[i]).replace(/[\r\n|]+/g, ' ').slice(0, 160) + '}' : '';
      return (i + 1) + '|' + t + String(l).replace(/\r?\n/g, ' ¶ ').replace(/\|/g, '/') + h;
    }).join('\n');
    const extra = [tags && tags.some(Boolean) ? P('addressee') : '', hints && hints.some(Boolean) ? P('hints') : ''].filter(Boolean).join('\n\n');
    return 'Target language: ' + (LANG_NAME[lang] || lang || 'Hebrew') + '\n' + (srcName(src) ? 'Source language: ' + srcName(src) + '\n' : '') + (extra ? extra + '\n\n' : '') +
      (context ? String(context).replace(/\s+$/, '') + '\n' : '') + 'Lines:\n' + body;
  };
  // 11.6.0: the translation memory first (tmem.js; S.improve and other callers - the engine passes hints / tm: false)
  AI.translateRole = async function (lines, lang, role, o) {
    o = o || {};
    await tmemLoad(o);                                        // 11.6.0
    const TM = tmem(o);
    if (!TM || !lines || !lines.length) return roleCore(lines, lang, role, o);
    const orig = lines.map((x) => String(x == null ? '' : x));
    let plan = null;
    try { plan = await TM.prepare(orig, lang, {src: o.src, context: o.context, titleId: o.titleId, level: LEVEL[role] || 1}); } catch (e) { plan = null; }
    if (!plan || !plan.direct.size) {
      const r0 = await roleCore(orig, lang, role, Object.assign({}, o, plan ? {hints: orig.map((x, i) => plan.hint[i] || ''), tmNote: plan.note} : {}));
      if (plan) { try { TM.done(plan, r0.level > 0 && !r0.partialFree ? r0.lines : [], {level: r0.level}); } catch (e) { /* the store */ } }
      return r0;
    }
    const out = new Array(orig.length).fill(null), ai = new Array(orig.length).fill(null);
    let lvl = 3;
    plan.direct.forEach((d, i) => { out[i] = TM.retag(orig[i], d.text); lvl = Math.min(lvl, Math.max(1, d.level || 1)); });
    const rest = orig.map((x, i) => (plan.direct.has(i) ? -1 : i)).filter((i) => i >= 0);
    if (o.context && typeof o.context.add === 'function') { try { o.context.add(orig.filter((x, i) => plan.direct.has(i)), out.filter((x) => x != null)); } catch (e) { /* context */ } }
    let res = {provider: 'tm', model: '', level: lvl, partialFree: 0};
    if (rest.length) {
      res = await roleCore(rest.map((i) => orig[i]), lang, role, Object.assign({}, o, {hints: rest.map((i) => plan.hint[i] || ''), tmNote: plan.note,
        tags: Array.isArray(o.tags) ? rest.map((i) => o.tags[i]) : o.tags}));
      rest.forEach((i, k) => { out[i] = res.lines[k]; if (res.level > 0 && !res.partialFree) ai[i] = res.lines[k]; });
    }
    try { TM.done(plan, ai, {level: res.level}); } catch (e) { /* the store */ }
    return {lines: out, provider: res.provider, model: res.model, level: rest.length ? Math.min(res.level, lvl) : lvl, partialFree: res.partialFree || 0};
  };
  async function roleCore(lines, lang, role, o) {
    o = o || {};
    const marked = lines.map(AI.stripTags), plain = marked.map((m) => m.text);
    let ctx = o.context && typeof o.context.block === 'function' ? o.context.block() : (typeof o.context === 'string' ? o.context : '');
    if (o.tmNote) ctx = (ctx ? ctx + '\n' : '') + o.tmNote;   // 11.6.0: name spellings from the translation memory
    const cands = AI.route(role, {producer: o.producer, producerModel: o.producerModel});
    const user = AI.userMessageTagged(plain, lang, ctx, o.tags, o.hints, o.src);
    let res = null, got = null;
    if (cands.length) {
      try {
        res = await AI.hedge(cands, {system: TRANSLATOR_RULES, user, maxTokens: Math.min(8192, 200 + plain.length * 90), fast: role === 'draft',
          whole: role !== 'draft', signal: o.signal, timeout: o.timeout}, (text) => {
          const p = AI.parseNumbered(text, plain.length, 0);
          return AI.validateLines(plain, p, lang).ok ? p : null;
        }, {after: o.after != null ? o.after : role === 'draft' ? 0 : -1, onAttempt: o.onAttempt});
        got = res.value;
      } catch (e) { if (o.signal && o.signal.aborted) throw e; if (o.onError) { try { o.onError(e); } catch (x) { /* display */ } } }
    }
    let level = LEVEL[role] || 1, provider = res ? res.provider : '', model = res ? res.model : '';
    if (!got) { const f = await AI.freeTranslate(plain, lang, {src: o.src, signal: o.signal}); got = f.lines; level = 0; provider = f.provider; model = ''; }
    const miss = got.map((x, i) => (x == null && plain[i].trim() ? i : -1)).filter((i) => i >= 0);
    if (miss.length) {
      const f = await AI.freeTranslate(miss.map((i) => plain[i]), lang, {src: o.src, signal: o.signal});
      miss.forEach((i, k) => { got[i] = f.lines[k]; });
    }
    const out = got.map((x, i) => AI.restoreTags(x == null ? plain[i] : x, marked[i].tags));
    if (o.context && typeof o.context.add === 'function' && level > 0) o.context.add(lines, out);
    return {lines: out, provider, model, level, partialFree: miss.length};
  }
  // polish / cross-check: only the lines that change come back ("N|text" or NONE)
  AI.polishLines = async function (items, lang, role, o) {
    o = o || {};
    const cands = AI.route(role, {producer: o.producer, producerModel: o.producerModel});
    if (!cands.length || !items.length) return {changed: {}, provider: '', model: ''};
    const ctx = o.context && typeof o.context.block === 'function' ? o.context.block() : '';
    const user = 'Target language: ' + (LANG_NAME[lang] || lang) + '\n' + P(role === 'check' ? 'check' : 'polish') + '\n' +
      (ctx ? ctx + '\n' : '') + 'Lines:\n' + items.map((x, i) => (i + 1) + '|' + (x.tags ? '[' + x.tags + '] ' : '') +
      String(x.src).replace(/\r?\n/g, ' ¶ ').replace(/\|/g, '/') + ' => ' + String(x.out).replace(/\r?\n/g, ' ¶ ').replace(/\|/g, '/')).join('\n');
    const res = await AI.hedge(cands, {system: TRANSLATOR_RULES, user, maxTokens: Math.min(8192, 200 + items.length * 90), signal: o.signal, whole: true},
      (text) => (/^\s*NONE\s*$/i.test(text) || /^\s*\d+\s*[|]/m.test(text) ? text : null), {after: -1, onAttempt: o.onAttempt});
    const changed = {};
    if (!/^\s*NONE\s*$/i.test(res.text)) {
      const p = AI.parseNumbered(res.text, items.length, 0);
      p.forEach((x, i) => { if (x && x !== items[i].out && AI.validateLines([items[i].src], [x], lang).ok) changed[i] = x; });
    }
    return {changed, provider: res.provider, model: res.model};
  };
  // the ear: Gemini only (Claude takes no audio). combined = hear + translate in one call (Gemini-only keys, C5)
  const num = (x) => typeof x === 'number' ? x : /^\d+(:\d+){1,2}([.,]\d+)?$/.test(String(x).trim()) ? String(x).trim().replace(',', '.').split(':').reduce((a, b) => a * 60 + Number(b), 0) : Number(x);
  AI.parseAsr = function (text, dur) {
    let o = null;
    try { o = JSON.parse(String(text || '').replace(/^\s*```(?:json)?|```\s*$/g, '').trim()); } catch (e) { return null; }
    const list = o && Array.isArray(o.cues) ? o.cues : Array.isArray(o) ? o : null;
    if (!list) return null;
    const cues = list.map((c) => ({s: num(c.s != null ? c.s : c.start), e: num(c.e != null ? c.e : c.end), text: String(c.text != null ? c.text : c.src || '').trim(),
      spk: String(c.spk || '').slice(0, 24), sg: /^[mf]$/.test(c.sg) ? c.sg : '?', to: String(c.to || '').slice(0, 24), tg: /^[mfp]$/.test(c.tg) ? c.tg : '?',
      c: isFinite(Number(c.c)) ? Math.max(0, Math.min(1, Number(c.c))) : 0.8, t: c.t != null ? String(c.t).trim() : null}))
      .filter((c) => c.text && isFinite(c.s) && isFinite(c.e) && c.e > c.s && c.s >= -1 && (!dur || c.s <= dur + 2));
    // timestamps out of order -> a malformed answer (W)
    for (let i = 1; i < cues.length; i++) if (cues[i].s + 3 < cues[i - 1].s) return null;
    return {cues, lang: String((o && o.lang) || '').slice(0, 5).toLowerCase()};
  };
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return (G.btoa ? G.btoa(s) : Buffer.from(s, 'binary').toString('base64')); };
  AI.asr = async function (audio, o) {
    o = o || {};
    if (!PROMPTS) await AI.loadPrompts();
    let cands = AI.route('ear');
    // 11.4.x: the first chunk (o.fast) asks a Flash-Lite model first - the shortest wait for the first line; the others
    // stay behind it as the fallback (a 404 / quota / invalid answer moves the hedge to the next one)
    if (o.fast) { const lite = (x) => /flash-lite/.test(String(x.model || '')); cands = cands.filter(lite).concat(cands.filter((x) => !lite(x))); }
    if (!cands.length) {
      const er = aiErr('gemini', AI.keys().gemini ? 'quota_all' : 'noear', AI.keys().gemini ? 'Gemini: every model is rate-limited for a moment' : 'Gemini: no Gemini key (hearing needs one)');
      // 9.4.2: when the parks end, so the engine retries then instead of giving up for the playback
      const left = Object.keys(park).map((m) => park[m].until - Date.now()).filter((x) => x > 0 && isFinite(x));
      er.wait = left.length ? Math.min.apply(null, left) : 60000;
      throw er;
    }
    const prompt = P('ear').replace('{title}', o.title ? ' titled "' + String(o.title).slice(0, 80) + '"' : '') +
      // B2: the title's original language (TMDb) helps with a Korean / Chinese / Japanese / Thai soundtrack (Cantonese or Mandarin?)
      (srcName(o.hint) ? '\nThe title\'s original language is ' + srcName(o.hint) + ': the dialogue is most likely in it (other languages may occur).' : '') +
      (o.combined ? '\n' + P('ear_translate').replace(/\{lang\}/g, LANG_NAME[o.lang] || o.lang || 'Hebrew') : '') +
      (o.prev && o.prev.length ? '\nThe previous lines, for names and terms (do not repeat them):\n' + o.prev.map((x) => '- ' + String(x).slice(0, 140)).join('\n') : '');
    let media;
    if (audio.fileUri) {
      media = {file_data: {file_uri: audio.fileUri}};
      if (audio.from != null) media.video_metadata = {start_offset: Math.max(0, Math.floor(audio.from)) + 's', end_offset: Math.ceil(audio.to) + 's'};
    } else media = {inline_data: {mime_type: audio.mime, data: audio.b64 || b64(audio.bytes)}};
    const parts = [media, {text: prompt}];
    if (media.video_metadata) { parts[0] = {file_data: media.file_data, video_metadata: media.video_metadata}; }
    const res = await AI.hedge(cands, {parts, schema: P('asr_schema') || undefined, json: true, maxTokens: 8192, signal: o.signal, timeout: o.timeout || 90000},
      (text) => AI.parseAsr(text, audio.dur), {after: o.after != null ? o.after : -1, onAttempt: o.onAttempt});
    return {cues: res.value.cues, lang: res.value.lang, provider: res.provider, model: res.model, ms: res.ms};
  };

  G.TNAI = AI;
  // the shell object is frozen (app.js): the assignment throws in strict mode and used to stop this file before loadModels()
  try { if (G.TN && !G.TN.AI && Object.isExtensible(G.TN)) G.TN.AI = AI; } catch (e) { /* frozen shell: self.TNAI is the handle */ }
  if (typeof module !== 'undefined' && module.exports) module.exports = AI;
  // 6.7.1: the model lists and prices are read once at start (in a page, not in node tests)
  else if (G.document && typeof G.fetch === 'function') AI.loadModels();
})(typeof self !== 'undefined' ? self : globalThis);
