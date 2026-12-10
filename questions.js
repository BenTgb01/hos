// Banque de questions. Pour en ajouter : copiez une ligne et modifiez-la.
// a = index de la bonne réponse (0 = première option). tip = explication en français.
window.CATEGORIES = [
  { id: "vocab", emoji: "📚", title: "Vocabulaire", desc: "Les mots du quotidien" },
  { id: "grammar", emoji: "✍️", title: "Grammaire", desc: "Les bases pour bien construire ses phrases" },
  { id: "phrases", emoji: "💬", title: "Phrases utiles", desc: "Pour se débrouiller en conversation" }
];

window.QUESTIONS = [
  // ---------- Vocabulaire ----------
  { c: "vocab", q: "What does “breakfast” mean?", o: ["Petit-déjeuner", "Déjeuner", "Dîner", "Goûter"], a: 0, tip: "Breakfast = le premier repas du jour." },
  { c: "vocab", q: "Which word means “maison”?", o: ["House", "Horse", "Hose", "Hour"], a: 0, tip: "House = maison. Horse = cheval." },
  { c: "vocab", q: "“Thursday” is…", o: ["Mardi", "Mercredi", "Jeudi", "Vendredi"], a: 2, tip: "Monday, Tuesday, Wednesday, Thursday, Friday…" },
  { c: "vocab", q: "What is the opposite of “cheap”?", o: ["Small", "Expensive", "Fast", "Old"], a: 1, tip: "Cheap = pas cher, expensive = cher." },
  { c: "vocab", q: "“Library” means…", o: ["Librairie", "Bibliothèque", "Liberté", "Livre"], a: 1, tip: "Faux ami ! Library = bibliothèque. Librairie = bookshop." },
  { c: "vocab", q: "Which one is a fruit?", o: ["Carrot", "Potato", "Apple", "Onion"], a: 2, tip: "Apple = pomme." },
  { c: "vocab", q: "“Tired” means…", o: ["Content", "Fatigué", "Affamé", "En retard"], a: 1, tip: "I'm tired = je suis fatigué(e)." },
  { c: "vocab", q: "What do you wear on your feet?", o: ["Gloves", "Hat", "Shoes", "Scarf"], a: 2, tip: "Shoes = chaussures." },
  { c: "vocab", q: "“Actually” means…", o: ["Actuellement", "En fait", "Souvent", "Jamais"], a: 1, tip: "Faux ami ! Actually = en fait. Actuellement = currently." },
  { c: "vocab", q: "Which word means “sœur” ?", o: ["Brother", "Sister", "Mother", "Cousin"], a: 1, tip: "Sister = sœur, brother = frère." },
  { c: "vocab", q: "“Weather” is about…", o: ["La météo", "Le temps (durée)", "Le week-end", "Le travail"], a: 0, tip: "Weather = la météo. Time = le temps qui passe." },
  { c: "vocab", q: "“To borrow” means…", o: ["Prêter", "Emprunter", "Acheter", "Voler"], a: 1, tip: "Borrow = emprunter. Lend = prêter." },

  // ---------- Grammaire ----------
  { c: "grammar", q: "She ___ a student.", o: ["am", "is", "are", "be"], a: 1, tip: "I am, you are, he/she/it IS." },
  { c: "grammar", q: "They ___ my friends.", o: ["is", "am", "are", "be"], a: 2, tip: "They / we / you → are." },
  { c: "grammar", q: "I ___ coffee every morning.", o: ["drinks", "drink", "drinking", "drank"], a: 1, tip: "Présent simple : pas de -s avec I, you, we, they." },
  { c: "grammar", q: "He ___ football on Sundays.", o: ["play", "plays", "playing", "is play"], a: 1, tip: "He / she / it → on ajoute -s au verbe." },
  { c: "grammar", q: "___ you like pizza?", o: ["Are", "Does", "Do", "Is"], a: 2, tip: "Question au présent avec you : Do you …?" },
  { c: "grammar", q: "Yesterday, I ___ to the market.", o: ["go", "goes", "went", "gone"], a: 2, tip: "Go → went (passé irrégulier)." },
  { c: "grammar", q: "There ___ two cats in the garden.", o: ["is", "are", "be", "am"], a: 1, tip: "Pluriel → there are." },
  { c: "grammar", q: "I'm ___ English right now.", o: ["study", "studies", "studying", "studied"], a: 2, tip: "Action en cours : am/is/are + verbe en -ing." },
  { c: "grammar", q: "This is ___ umbrella.", o: ["a", "an", "the an", "some"], a: 1, tip: "On utilise an devant un son voyelle : an umbrella." },
  { c: "grammar", q: "She doesn't ___ spicy food.", o: ["likes", "like", "liking", "liked"], a: 1, tip: "Après doesn't, le verbe reste à l'infinitif : doesn't like." },
  { c: "grammar", q: "Tomorrow I ___ visit my aunt.", o: ["will", "did", "am", "has"], a: 0, tip: "Futur simple : will + verbe." },
  { c: "grammar", q: "My bag is ___ than yours.", o: ["heavy", "heavier", "heaviest", "more heavy"], a: 1, tip: "Comparatif : heavy → heavier than." },

  // ---------- Phrases utiles ----------
  { c: "phrases", q: "How do you ask someone's name?", o: ["How are you?", "What's your name?", "Where are you?", "Who is it?"], a: 1, tip: "What's your name? = Comment tu t'appelles ?" },
  { c: "phrases", q: "“Nice to meet you!” means…", o: ["Au revoir !", "Enchanté(e) !", "Merci beaucoup !", "Bonne chance !"], a: 1, tip: "On le dit lors d'une première rencontre." },
  { c: "phrases", q: "How do you politely ask for the bill?", o: ["Give me money.", "Can I have the bill, please?", "I go now.", "Bill is where?"], a: 1, tip: "Can I have … , please ? est poli et très courant." },
  { c: "phrases", q: "Someone says “How's it going?”. A good answer is…", o: ["Yes, please.", "Pretty good, thanks!", "It's a book.", "At six o'clock."], a: 1, tip: "How's it going ? = Ça va ?" },
  { c: "phrases", q: "You don't understand. You say…", o: ["Sorry, could you repeat that?", "Goodbye!", "I am agree.", "No problem you."], a: 0, tip: "Could you repeat that? = Pouvez-vous répéter ?" },
  { c: "phrases", q: "“See you later!” means…", o: ["Je ne vous vois pas", "À plus tard !", "Je te vois demain", "Regarde ça !"], a: 1, tip: "Une façon décontractée de dire au revoir." },
  { c: "phrases", q: "How do you ask for directions?", o: ["Where is the station?", "What is station?", "Station where you?", "Is where station?"], a: 0, tip: "Where is the …? = Où est … ?" },
  { c: "phrases", q: "“I'm just looking, thanks.” is said…", o: ["Au restaurant", "Dans un magasin", "À l'aéroport", "Au téléphone"], a: 1, tip: "Réponse classique d'un client quand le vendeur propose son aide." },
  { c: "phrases", q: "“Could you help me, please?” is…", o: ["Une demande d'aide polie", "Un remerciement", "Une excuse", "Un ordre"], a: 0, tip: "Could you … ? rend la demande plus polie que Can you … ?" },
  { c: "phrases", q: "Someone says “Thank you!”. You answer…", o: ["You're welcome!", "Good night!", "I'm fine.", "Excuse me!"], a: 0, tip: "You're welcome = de rien." },
  { c: "phrases", q: "“I'd like a coffee, please.” means…", o: ["Je déteste le café", "Je voudrais un café", "J'ai un café", "J'aime ce café"], a: 1, tip: "I'd like = I would like = je voudrais." },
  { c: "phrases", q: "“What time is it?” asks for…", o: ["La météo", "L'heure", "Le prix", "La date"], a: 1, tip: "What time is it? = Quelle heure est-il ?" }
];

// Un mot du jour par date (tourne automatiquement).
window.WORDS = [
  ["Cozy", "Confortable, douillet", "I love my cozy room."],
  ["Reliable", "Fiable", "He is a reliable friend."],
  ["Improve", "S'améliorer / améliorer", "I want to improve my English."],
  ["Fluent", "Courant (langue)", "She is fluent in three languages."],
  ["Mistake", "Erreur", "Don't be afraid of making mistakes."],
  ["Challenge", "Défi", "This is a fun challenge!"],
  ["Proud", "Fier / fière", "I'm proud of you."],
  ["Journey", "Voyage, parcours", "Learning is a long journey."],
  ["Strengthen", "Renforcer", "Practice strengthens memory."],
  ["Effort", "Effort", "Good effort today!"],
  ["Habit", "Habitude", "Make English a daily habit."],
  ["Goal", "Objectif", "My goal is to speak without fear."],
  ["Together", "Ensemble", "We learn better together."],
  ["Sharp", "Vif / pointu", "Keep your mind sharp."]
];
