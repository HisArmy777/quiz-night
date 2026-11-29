QuizGames.add({
  tag: "General",
  title: "US Civics",
  theme: "How American government works",
  categories: [
    { name: "Three Branches", clues: [
      { q: "Which branch of government makes the laws?", a: "Legislative", alt: ["Congress", "Legislative branch"] },
      { q: "Which branch does the President lead?", a: "Executive", alt: ["Executive branch"] },
      { q: "Which branch includes the courts?", a: "Judicial", alt: ["Judicial branch", "Judiciary"] },
      { q: "What system lets each branch limit the powers of the others?", a: "Checks and balances" },
      { q: "What is the President's power to reject a bill called?", a: "Veto", alt: ["The veto"] },
    ] },
    { name: "Congress", clues: [
      { q: "Which chamber of Congress is the smaller one?", a: "Senate", alt: ["The Senate"] },
      { q: "How many senators does each state have?", a: "2" },
      { q: "How many voting members are in the House of Representatives?", a: "435" },
      { q: "Who leads the House of Representatives?", a: "Speaker of the House", alt: ["The Speaker", "Speaker"] },
      { q: "What is a very long speech used to delay a vote on a bill called?", a: "Filibuster" },
    ] },
    { name: "The Courts", clues: [
      { q: "What is the highest court in the United States?", a: "Supreme Court", alt: ["The Supreme Court"] },
      { q: "How many justices normally serve on the nation's top bench?", a: "9" },
      { q: "What group of citizens decides the verdict in a trial?", a: "Jury", alt: ["A jury"] },
      { q: "Who was the first female US justice, appointed in 1981?", a: "Sandra Day O'Connor", alt: ["O'Connor"] },
      { q: "Which 1803 case established that courts can strike down unconstitutional laws?", a: "Marbury v. Madison", alt: ["Marbury vs Madison", "Marbury"] },
    ] },
    { name: "Bill of Rights", clues: [
      { q: "How many amendments make up the Bill of Rights?", a: "10" },
      { q: "Which amendment protects freedom of speech?", a: "First Amendment", alt: ["1st", "First", "1st Amendment"] },
      { q: "Which amendment lets a person refuse to testify against themselves?", a: "Fifth Amendment", alt: ["5th", "Fifth", "5th Amendment"] },
      { q: "Which amendment protects against unreasonable searches and seizures?", a: "Fourth Amendment", alt: ["4th", "Fourth", "4th Amendment"] },
      { q: "Which amendment bans cruel and unusual punishment?", a: "Eighth Amendment", alt: ["8th", "Eighth", "8th Amendment"] },
    ] },
    { name: "Elections", clues: [
      { q: "How old must you be to vote in a US federal election?", a: "18" },
      { q: "In which month is the presidential Election Day held?", a: "November" },
      { q: "How old must a person be to become President?", a: "35" },
      { q: "What body formally chooses the President after the popular vote?", a: "Electoral College", alt: ["The Electoral College"] },
      { q: "How many electoral votes are needed to win the presidency?", a: "270" },
    ] },
  ],
  final: { category: "Amending", q: "Which amendment limits a President to being elected only twice?", a: "22nd Amendment", alt: ["22nd", "Twenty-second", "Twenty-second Amendment"] },
});
