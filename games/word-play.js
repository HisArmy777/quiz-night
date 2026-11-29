QuizGames.add({
  tag: "General",
  title: "Word Play",
  theme: "Spelling, grammar and fun with English",
  categories: [
    { name: "Grammar Class", clues: [
      { q: "What kind of word names a person, place or thing?", a: "Noun" },
      { q: "What kind of word shows an action?", a: "Verb" },
      { q: "What kind of word describes a person or thing, like \"tall\" or \"blue\"?", a: "Adjective" },
      { q: "What kind of word often ends in -ly and tells how something is done?", a: "Adverb" },
      { q: "What kind of word joins parts of a sentence, like \"and\" or \"but\"?", a: "Conjunction" },
    ] },
    { name: "Word Pairs", clues: [
      { q: "What do you call a shortened form of a word, like \"Dr.\" for Doctor?", a: "Abbreviation" },
      { q: "What is a word that means the opposite of another word?", a: "Antonym" },
      { q: "What do you call two words squeezed into one, like \"can't\" or \"we'll\"?", a: "Contraction" },
      { q: "What do you call a word made by rearranging the letters of another word?", a: "Anagram" },
      { q: "What do you call a word that sounds like another but means something else?", a: "Homophone", alt: ["Homonym"] },
    ] },
    { name: "Groups of Animals", clues: [
      { q: "A group of lions is called a what?", a: "Pride" },
      { q: "A group of wolves is called a what?", a: "Pack" },
      { q: "A group of geese on the ground is called a what?", a: "Gaggle" },
      { q: "A group of owls is called a what?", a: "Parliament" },
      { q: "A group of flamingos is famously called a what?", a: "Flamboyance" },
    ] },
    { name: "Figures of Speech", clues: [
      { q: "What do you call words that end with the same sound?", a: "Rhyme", alt: ["Rhyming words", "Rhymes"] },
      { q: "What compares two things using \"like\" or \"as\"?", a: "Simile" },
      { q: "What do you call a word that imitates a sound, like \"buzz\"?", a: "Onomatopoeia" },
      { q: "What is an extreme exaggeration, like \"I've told you a million times\"?", a: "Hyperbole" },
      { q: "What is the repeating of the same starting sound, as in \"Peter Piper picked\"?", a: "Alliteration" },
    ] },
    { name: "Punctuation", clues: [
      { q: "What mark goes at the end of a question?", a: "Question mark" },
      { q: "What mark shows excitement at the end of a sentence?", a: "Exclamation point", alt: ["Exclamation mark"] },
      { q: "What mark shows possession or a missing letter?", a: "Apostrophe" },
      { q: "What mark is made of a dot above a comma?", a: "Semicolon" },
      { q: "What are three dots in a row, showing something left out, called?", a: "Ellipsis" },
    ] },
  ],
  final: { category: "Special sentences", q: "What is the word for a sentence that uses every letter of the alphabet?", a: "Pangram" },
});
