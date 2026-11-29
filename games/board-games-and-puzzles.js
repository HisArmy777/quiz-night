QuizGames.add({
  tag: "General",
  title: "Board Games and Puzzles",
  theme: "Table games, cards and puzzles",
  categories: [
    { name: "Monopoly", clues: [
      { q: "Which Monopoly corner space sends you straight behind bars?", a: "Go to Jail" },
      { q: "What do you collect when you pass Go?", a: "200 dollars", alt: ["$200", "200"] },
      { q: "What small green buildings do you put on property before hotels?", a: "Houses", alt: ["House"] },
      { q: "How many railroads are on the Monopoly board?", a: "4" },
      { q: "What color is the property group that includes Park Place?", a: "Dark blue", alt: ["Blue", "Navy"] },
    ] },
    { name: "Chess", clues: [
      { q: "Which chess piece moves in an L shape?", a: "Knight" },
      { q: "What is the winning move that traps the king called?", a: "Checkmate" },
      { q: "Which piece moves only diagonally?", a: "Bishop" },
      { q: "What special move lets the king and rook move at the same time?", a: "Castling", alt: ["Castle"] },
      { q: "What French term names the special pawn capture of a pawn that just moved two squares?", a: "En passant" },
    ] },
    { name: "Card Table", clues: [
      { q: "How many cards are in a standard deck without jokers?", a: "52" },
      { q: "In which card game do you shout its name when you have one card left?", a: "Uno" },
      { q: "In which game do you try to get 21 without going over?", a: "Blackjack", alt: ["Twenty-one"] },
      { q: "What is the highest-ranking hand in standard poker, ace-high in one suit?", a: "Royal flush" },
      { q: "In which four-player trick-taking game do you bid and then play with a dummy hand?", a: "Bridge", alt: ["Contract bridge"] },
    ] },
    { name: "Family Favorites", clues: [
      { q: "In which game do you spell words with lettered tiles for points?", a: "Scrabble" },
      { q: "In which game do you sink your opponent's hidden ships?", a: "Battleship", alt: ["Battleships"] },
      { q: "In which game do you pull wooden blocks from a tower?", a: "Jenga" },
      { q: "In which game do you conquer the world with armies and dice?", a: "Risk" },
      { q: "Which game has players building roads and settlements with wood, brick and sheep?", a: "Catan", alt: ["Settlers of Catan", "The Settlers of Catan"] },
    ] },
    { name: "Puzzles", clues: [
      { q: "What puzzle is made of interlocking pieces that form a picture?", a: "Jigsaw", alt: ["Jigsaw puzzle"] },
      { q: "What six-colored twisting cube was invented by a Hungarian professor?", a: "Rubik's Cube", alt: ["Rubiks"] },
      { q: "What number puzzle uses a 9 by 9 grid?", a: "Sudoku" },
      { q: "What puzzle asks you to fill a grid of words from clues across and down?", a: "Crossword", alt: ["Crossword puzzle"] },
      { q: "What ancient Chinese puzzle uses seven flat pieces to make shapes?", a: "Tangram", alt: ["Tangrams"] },
    ] },
  ],
  final: { category: "Game numbers", q: "How many squares are on a standard Scrabble board?", a: "225" },
});
