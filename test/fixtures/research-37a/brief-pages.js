// TB-37A acceptance fixture: synthetic extracted page text for one fictional
// research brief. Nothing here is a real document, service, bot or account.
//
// The text stands for what a local PDF extractor returns: a running header
// that repeats on every page, and a body. A prompt that crosses a page break
// continues in the next body with no inserted line, so the exact prompt text
// is the two bodies joined with one newline.
const totalPages = 6;
const header = (page) =>
  `TB-37A fictional brief · page ${page} of ${totalPages}`;

const pages = [
  {
    page: 1,
    header: header(1),
    body: [
      "TB-37A research brief (fictional)",
      "1. Research goal",
      "Compare three fictional ferry electrification options for the Northharbor route and recommend one.",
      "গবেষণার লক্ষ্য: উত্তর বন্দর রুটের জন্য তিনটি কাল্পনিক ফেরি বৈদ্যুতিকীকরণ বিকল্পের তুলনা করুন এবং একটি সুপারিশ করুন।",
      "2. Requirements",
      "- Cite every source with a working link.",
      "- Report cost, schedule and risk in one table.",
      "- সাধারণ নির্দেশ: প্রতিটি উৎসের জন্য একটি কার্যকরী লিংক দিন।",
    ].join("\n"),
  },
  {
    page: 2,
    header: header(2),
    body: [
      "3. Common prompt (send to all five AI services, in this order)",
      "Compare the three fictional ferry electrification options for the Northharbor route.",
      "Cover purchase cost, charging time and crew training for each option.",
    ].join("\n"),
  },
  {
    page: 3,
    header: header(3),
    body: [
      "State one recommendation and list the two strongest risks.",
      "উত্তরের শেষে একটি সারসংক্ষেপ দিন।",
      "4. Quoted example (do not send)",
      '"Example only: summarise last year\'s fictional ferry report in three lines."',
      "5. Forbidden topic",
      "Do not name real people, real companies or real vessels.",
      "নিষিদ্ধ বিষয়: কোনো বাস্তব ব্যক্তি, প্রতিষ্ঠান বা জাহাজের নাম উল্লেখ করবেন না।",
    ].join("\n"),
  },
  {
    page: 4,
    header: header(4),
    body: [
      "6. Destinations and order",
      "| Order | Destination | Requested mode |",
      "| --- | --- | --- |",
      "| 1 | Qwen | Deep Research |",
      "| 2 | Claude | Deep Research |",
      "| 3 | ChatGPT | Deep Research |",
      "| 4 | Gemini | Deep Research |",
      "| 5 | Grok | Search |",
      "Send the common prompt to these five destinations only, one at a time.",
    ].join("\n"),
  },
  {
    page: 5,
    header: header(5),
    body: [
      "7. Bot prompts (send each bot only its own prompt)",
      "| Bot | Identifier | Requested mode | Prompt |",
      "| --- | --- | --- | --- |",
      "| A | bot-northwind | Deep Research | Northwind bot: list the fictional charging schedules for option 1. |",
      "| B | bot-tidewater | Search | Tidewater bot: which fictional crew training hours apply to option 2? |",
      '| C | bot-lantern | Chat | Lantern bot: list the fictional spare-parts suppliers for option 3; mark each "unverified". |',
    ].join("\n"),
  },
  {
    page: 6,
    header: header(6),
    body: [
      "8. Output",
      "Save one report per answer in one folder and produce an index.",
      "9. Exclusions",
      "Do not send the quoted example in section 4.",
      "Do not send any bot prompt to an AI service.",
    ].join("\n"),
  },
];

module.exports = {
  briefId: "tb37a-brief",
  languages: ["en", "bn"],
  totalPages,
  pages,
  header,
};
