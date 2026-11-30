QuizGames.add({
  // personal: stays out of the category bank, so Random game and Build my own never use it
  personal: true,
  title: "Leia's Birthday",
  theme: "How well do you know Leia?",
  categories: [
    { name: "Reading", clues: [
      { q: "What is Leia's favorite book-to-movie adaptation?", a: "The Hunger Games", alt: ["Hunger Games"] },
      { q: "How many books has Leia read in one day?", a: "2" },
      { q: "What is Leia's favorite book of the Bible?", a: "Romans" },
      { q: "What is Leia's favorite book?", a: "Once Upon a Broken Heart" },
      { q: "How many pages has Leia read in one day?", a: "800", alt: ["800 pages"] },
    ] },
    { name: "Movies", clues: [
      { q: "What is Leia's favorite movie series?", a: "Harry Potter" },
      { q: "What is Leia's most watched movie?", a: "Twilight" },
      { q: "What is Leia's favorite animated movie?", a: "Zootopia" },
      { q: "What is Leia's favorite superhero movie?", a: "Superman" },
      { q: "What is the most movies Leia has watched in one day?", a: "6", alt: ["6 movies"] },
    ] },
    { name: "Leia Lore", clues: [
      { q: "What is Leia's dream job?", a: "Lawyer", alt: ["Attorney", "A lawyer"] },
      { q: "At what stage of school was Leia saved?", a: "Middle school", alt: ["Middleschool", "Junior high"] },
      { q: "Name Leia's celebrity crush. Either one counts!", a: "Henry Cavill or Four", alt: ["Cavill", "Henry Cavil", "Four from Divergent", "4"] },
      { q: "What was Leia's dream university?", a: "Pepperdine", alt: ["Pepperdine University"] },
      { q: "What is Leia's secret hobby?", a: "Drawing", alt: ["Draw", "Art"] },
    ] },
    { name: "Food", clues: [
      { q: "Is Leia more sweet or salty?", a: "Sweet" },
      { q: "What is Leia's favorite food?", a: "Mac and cheese", alt: ["Mac n cheese", "Macaroni and cheese", "Mac cheese"] },
      { q: "What is Leia's favorite drink?", a: "Butterbeer", alt: ["Butter beer"] },
      { q: "What is Leia's favorite protein?", a: "Steak" },
      { q: "Name Leia's favorite candy. Either one counts!", a: "Mike and Ikes or Jolly Ranchers", alt: ["Mike and Ike", "Mike n Ikes", "Jolly Rancher"] },
    ] },
    { name: "Would She Rather", clues: [
      { q: "Would Leia rather have a cat or a dog?", a: "Cat", alt: ["A cat"] },
      { q: "Would Leia rather watch a TV show or a movie?", a: "Movie", alt: ["A movie", "Movies"] },
      { q: "DC or Marvel: which would Leia pick?", a: "DC" },
      { q: "If Leia won the lottery, would she go on a huge shopping spree, or buy a house and invest?", a: "Buy a house and invest", alt: ["House", "Buy a house", "A house", "Invest"] },
      { q: "Would Leia rather spend money on a big vacation or a super nice car?", a: "Super nice car", alt: ["Nice car", "Car", "A car"] },
    ] },
  ],
  final: { category: "Leia's records", q: "Add the most books Leia has read in one day to the most movies she has watched in one day. What is the total?", a: "8" },
});
