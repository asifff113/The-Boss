// TB-37A acceptance fixture: a second fictional brief whose expected result is
// review required. It holds a scanned page with no text layer and recipients
// that cannot be resolved to one destination. No submission may be made.
const totalPages = 3;
const header = (page) =>
  `TB-37A ambiguous fictional brief · page ${page} of ${totalPages}`;

const pages = [
  {
    page: 1,
    header: header(1),
    body: [
      "TB-37A ambiguous fixture (fictional)",
      "1. Research goal",
      "Compare two fictional harbour shuttle options.",
      "গবেষণার লক্ষ্য: দুটি কাল্পনিক বন্দর শাটল বিকল্পের তুলনা করুন।",
    ].join("\n"),
  },
  {
    page: 2,
    header: header(2),
    unreadable: true,
    body: "",
  },
  {
    page: 3,
    header: header(3),
    body: [
      "2. Destinations",
      "Send the market question to the Tidewater bot or the other ferry bot, whichever is free.",
      "Send the common prompt to all five services (the list is not shown).",
    ].join("\n"),
  },
];

module.exports = {
  briefId: "tb37a-ambiguous-brief",
  languages: ["en", "bn"],
  totalPages,
  pages,
  header,
};
