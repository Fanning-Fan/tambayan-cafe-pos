// Tambayan Cafe - Digitized Menu Data (Extracted from uploaded menu photos)
// Works offline across both POS (index.html) and Customer QR Menu (menu.html)

// Bump alongside CACHE_NAME in sw.js whenever deploying a new build
window.TAMBAYAN_APP_VERSION = "v1.37";

window.TAMBAYAN_MODIFIER_GROUPS = {
  temp: {
    id: "temp",
    label: "Temperature",
    type: "single",
    required: true,
    defaultOption: "Iced",
    options: [
      { name: "Iced", price: 0 },
      { name: "Hot", price: 0 }
    ]
  },
  wingFlavorSingle: {
    id: "wingFlavorSingle",
    label: "Wing Flavor (Pick 1)",
    type: "single",
    required: true,
    defaultOption: "Buffalo",
    options: [
      { name: "Buffalo", price: 0 },
      { name: "Garlic Parmesan Cheese", price: 0 },
      { name: "Yangneom", price: 0 },
      { name: "Smoky BBQ", price: 0 },
      { name: "Salted Egg", price: 0 },
      { name: "Honey Sriracha", price: 0 }
    ]
  },
  wingFlavorMulti: {
    id: "wingFlavorMulti",
    label: "Wing Flavors (Pick 1 to 3)",
    type: "multi",
    min: 1,
    max: 3,
    required: true,
    options: [
      { name: "Buffalo", price: 0 },
      { name: "Garlic Parmesan Cheese", price: 0 },
      { name: "Yangneom", price: 0 },
      { name: "Smoky BBQ", price: 0 },
      { name: "Salted Egg", price: 0 },
      { name: "Honey Sriracha", price: 0 }
    ]
  },
  comboDrink: {
    id: "comboDrink",
    label: "Drink Choice",
    type: "single",
    required: true,
    defaultOption: "Iced Lemon Tea",
    options: [
      { name: "Iced Lemon Tea", price: 0 },
      { name: "Cucumber", price: 0 }
    ]
  },
  wingAddons: {
    id: "wingAddons",
    label: "Optional Add-Ons",
    type: "multi",
    min: 0,
    max: 2,
    required: false,
    options: [
      { name: "Extra Cup of Rice", price: 15 },
      { name: "Extra Glass of Drink", price: 15 }
    ]
  },
  friesFlavor: {
    id: "friesFlavor",
    label: "Fries Flavor",
    type: "single",
    required: true,
    defaultOption: "Original with Ketchup Dip",
    options: [
      { name: "Original with Ketchup Dip", price: 0 },
      { name: "Cheese", price: 0 },
      { name: "BBQ", price: 0 },
      { name: "Sour Cream", price: 0 }
    ]
  }
};

window.TAMBAYAN_CATEGORIES = [
  { id: "all", name: "All Items", icon: "☕" },
  { id: "classic-coffee", name: "Classic Coffees", icon: "☕" },
  { id: "coffee-specials", name: "Coffee Specials", icon: "✨" },
  { id: "matcha", name: "Matcha Series", icon: "🍵" },
  { id: "milk-cloud", name: "Milk Cloud Foam", icon: "☁️" },
  { id: "non-coffee", name: "Non-Coffee Milk", icon: "🥛" },
  { id: "frappes", name: "Frappe Series", icon: "🧊" },
  { id: "coolers-shakes", name: "Sodas, Shakes & Halo-Halo", icon: "🥤" },
  { id: "wings", name: "Tambayan Wings", icon: "🍗" },
  { id: "silogs-meals", name: "Silogs & Meals", icon: "🍳" },
  { id: "bites-snacks", name: "Bites, Korean & Burgers", icon: "🍔" },
  { id: "beverages", name: "Bottled & Canned", icon: "🥫" },
  { id: "spirits", name: "Spirits (Per Shot)", icon: "🥃" }
];

window.TAMBAYAN_DEFAULT_MENU = [
  // Classic Coffees & Coffee Dessert
  { id: "cc-1", category: "classic-coffee", name: "Americano", price: 129, modifiers: ["temp"], available: true },
  { id: "cc-2", category: "classic-coffee", name: "Cortado", price: 129, modifiers: ["temp"], available: true },
  { id: "cc-3", category: "classic-coffee", name: "Flat White", price: 129, modifiers: ["temp"], available: true },
  { id: "cc-4", category: "classic-coffee", name: "Latte", price: 139, modifiers: ["temp"], badge: "Popular", desc: "Espresso balanced with silky steamed milk and finished with a delicate layer of microfoam.", available: true },
  { id: "cc-5", category: "classic-coffee", name: "Cappuccino", price: 139, modifiers: ["temp"], available: true },
  { id: "cc-6", category: "classic-coffee", name: "Macchiato", price: 129, modifiers: ["temp"], available: true },
  { id: "cc-7", category: "classic-coffee", name: "Affogato", price: 169, modifiers: [], badge: "Coffee Dessert", desc: "Vanilla ice cream topped with a rich shot of freshly brewed espresso.", available: true },

  // Coffee Specials
  { id: "cs-1", category: "coffee-specials", name: "Caramel Latte", price: 149, modifiers: ["temp"], available: true },
  { id: "cs-2", category: "coffee-specials", name: "Salted Caramel Latte", price: 149, modifiers: ["temp"], available: true },
  { id: "cs-3", category: "coffee-specials", name: "Chocolate Mocha Latte", price: 149, modifiers: ["temp"], available: true },
  { id: "cs-4", category: "coffee-specials", name: "White Mocha Latte", price: 149, modifiers: ["temp"], available: true },
  { id: "cs-5", category: "coffee-specials", name: "Spanish Latte", price: 159, modifiers: ["temp"], available: true },
  { id: "cs-6", category: "coffee-specials", name: "Butterscotch Latte", price: 149, modifiers: ["temp"], available: true },
  { id: "cs-7", category: "coffee-specials", name: "Macadamia Nut Latte", price: 149, modifiers: ["temp"], available: true },
  { id: "cs-8", category: "coffee-specials", name: "Vanilla Latte", price: 159, modifiers: ["temp"], available: true },
  { id: "cs-9", category: "coffee-specials", name: "Strawberry Latte", price: 159, modifiers: ["temp"], available: true },
  { id: "cs-10", category: "coffee-specials", name: "Kokonut Latte", price: 149, modifiers: ["temp"], available: true },
  { id: "cs-11", category: "coffee-specials", name: "Cheesecake Latte", price: 149, modifiers: ["temp"], available: true },
  { id: "cs-12", category: "coffee-specials", name: "Peach Garden Latte", price: 159, modifiers: ["temp"], available: true },
  { id: "cs-13", category: "coffee-specials", name: "Pecan Praline Latte", price: 149, modifiers: ["temp"], available: true },
  { id: "cs-14", category: "coffee-specials", name: "Roasted Almond Latte", price: 149, modifiers: ["temp"], available: true },
  { id: "cs-15", category: "coffee-specials", name: "Caramel Macchiato", price: 149, modifiers: ["temp"], badge: "Featured", desc: "Espresso blended with creamy milk, sweet caramel, and rich foam finished with caramel drizzle.", available: true },
  { id: "cs-16", category: "coffee-specials", name: "Salted Caramel Macchiato", price: 149, modifiers: ["temp"], available: true },

  // Matcha Series
  { id: "ma-1", category: "matcha", name: "Matcha Latte", price: 190, modifiers: ["temp"], badge: "Featured", available: true },
  { id: "ma-2", category: "matcha", name: "Ube Matcha Latte", price: 210, modifiers: [], available: true },
  { id: "ma-3", category: "matcha", name: "Dirty Matcha", price: 230, modifiers: [], available: true },
  { id: "ma-4", category: "matcha", name: "Strawberry Matcha", price: 210, modifiers: [], available: true },
  { id: "ma-5", category: "matcha", name: "Blueberry Matcha", price: 210, modifiers: [], available: true },

  // Milk Cloud Foam Series (All ₱99)
  { id: "mc-1", category: "milk-cloud", name: "Caramel Drift", price: 99, modifiers: [], desc: "Sweet flavored milk topped with rich, salted cold foam.", available: true },
  { id: "mc-2", category: "milk-cloud", name: "Golden Butterscotch", price: 99, modifiers: [], desc: "Sweet flavored milk topped with rich, salted cold foam.", available: true },
  { id: "mc-3", category: "milk-cloud", name: "Salted Caramel Sky", price: 99, modifiers: [], desc: "Sweet flavored milk topped with rich, salted cold foam.", available: true },
  { id: "mc-4", category: "milk-cloud", name: "Chocolaty Drift", price: 99, modifiers: [], desc: "Sweet flavored milk topped with rich, salted cold foam.", available: true },
  { id: "mc-5", category: "milk-cloud", name: "Cheezy Cheesecake", price: 99, modifiers: [], desc: "Sweet flavored milk topped with rich, salted cold foam.", available: true },
  { id: "mc-6", category: "milk-cloud", name: "Pink Strawberry Cloud", price: 99, modifiers: [], desc: "Sweet flavored milk topped with rich, salted cold foam.", available: true },
  { id: "mc-7", category: "milk-cloud", name: "Blueberry Midnight Sky", price: 99, modifiers: [], desc: "Sweet flavored milk topped with rich, salted cold foam.", available: true },
  { id: "mc-8", category: "milk-cloud", name: "Green Apple Cloud", price: 99, modifiers: [], desc: "Sweet flavored milk topped with rich, salted cold foam.", available: true },
  { id: "mc-9", category: "milk-cloud", name: "Blue Lemon Horizon", price: 99, modifiers: [], desc: "Sweet flavored milk topped with rich, salted cold foam.", available: true },
  { id: "mc-10", category: "milk-cloud", name: "Hawaiian Macadamia Cloud", price: 99, modifiers: [], desc: "Sweet flavored milk topped with rich, salted cold foam.", available: true },
  { id: "mc-11", category: "milk-cloud", name: "Toasted Almond Cloud", price: 99, modifiers: [], desc: "Sweet flavored milk topped with rich, salted cold foam.", available: true },
  { id: "mc-12", category: "milk-cloud", name: "Sweet Peach Garden Cloud", price: 99, modifiers: [], desc: "Sweet flavored milk topped with rich, salted cold foam.", available: true },
  { id: "mc-13", category: "milk-cloud", name: "Coconut Paraiso Cloud", price: 99, modifiers: [], desc: "Sweet flavored milk topped with rich, salted cold foam.", available: true },
  { id: "mc-14", category: "milk-cloud", name: "Pecan Praline Cloud-Nine", price: 99, modifiers: [], desc: "Sweet flavored milk topped with rich, salted cold foam.", available: true },

  // Non-Coffee Milk
  { id: "nc-1", category: "non-coffee", name: "Blueberry Milk", price: 120, modifiers: [], available: true },
  { id: "nc-2", category: "non-coffee", name: "Strawberry Milk", price: 120, modifiers: [], available: true },
  { id: "nc-3", category: "non-coffee", name: "Biscoff Milk", price: 140, modifiers: [], available: true },
  { id: "nc-4", category: "non-coffee", name: "Milosaurus", price: 125, modifiers: [], badge: "Must Try", desc: "Sweet flavored Milosaurus milk topped with rich, salted cold foam.", available: true },
  { id: "nc-5", category: "non-coffee", name: "Milky Ube", price: 120, modifiers: [], available: true },
  { id: "nc-6", category: "non-coffee", name: "Pistachio Milk", price: 120, modifiers: [], available: true },
  { id: "nc-7", category: "non-coffee", name: "ChocoPistache Milk", price: 130, modifiers: [], available: true },

  // Frappe Series (Non-Coffee & Coffee)
  { id: "fr-1", category: "frappes", name: "Cookies and Cream Frappe", price: 190, modifiers: [], desc: "Non-Coffee Frappe", available: true },
  { id: "fr-2", category: "frappes", name: "Milo Madness Frappe", price: 170, modifiers: [], desc: "Non-Coffee Frappe", available: true },
  { id: "fr-3", category: "frappes", name: "Double Choco Chip Frappe", price: 190, modifiers: [], desc: "Non-Coffee Frappe", available: true },
  { id: "fr-4", category: "frappes", name: "Classic Nutella Frappe", price: 210, modifiers: [], desc: "Non-Coffee Frappe", available: true },
  { id: "fr-5", category: "frappes", name: "Lotus Biscoff Frappe", price: 190, modifiers: [], desc: "Non-Coffee Frappe", available: true },
  { id: "fr-6", category: "frappes", name: "Classic Strawberry Frappe", price: 180, modifiers: [], desc: "Non-Coffee Frappe", available: true },
  { id: "fr-7", category: "frappes", name: "Classic Blueberry Frappe", price: 180, modifiers: [], desc: "Non-Coffee Frappe", available: true },
  { id: "fr-8", category: "frappes", name: "Ubelicious Frappe", price: 190, modifiers: [], desc: "Non-Coffee Frappe", available: true },
  { id: "fr-9", category: "frappes", name: "Matchamazing Frappe", price: 190, modifiers: [], desc: "Non-Coffee Frappe", available: true },
  { id: "fr-10", category: "frappes", name: "Pistachio Frappe", price: 190, modifiers: [], desc: "Non-Coffee Frappe", available: true },
  { id: "fr-11", category: "frappes", name: "Coffee Classic Frappucino", price: 170, modifiers: [], desc: "Coffee Frappe", available: true },
  { id: "fr-12", category: "frappes", name: "Java Choco Chip Frappucino", price: 190, modifiers: [], desc: "Coffee Frappe", available: true },
  { id: "fr-13", category: "frappes", name: "Caramel Frappucino", price: 180, modifiers: [], desc: "Coffee Frappe", available: true },
  { id: "fr-14", category: "frappes", name: "Salted Caramel Frappucino", price: 180, modifiers: [], desc: "Coffee Frappe", available: true },
  { id: "fr-15", category: "frappes", name: "Mocha Frappucino", price: 180, modifiers: [], desc: "Coffee Frappe", available: true },

  // Fizzy Fruit Sodas, Fresh Milkshakes & Halo-Halo
  { id: "cs-f1", category: "coolers-shakes", name: "Strawberry Fizz", price: 50, modifiers: [], desc: "Fizzy Fruit Soda", available: true },
  { id: "cs-f2", category: "coolers-shakes", name: "Blueberry Burst", price: 50, modifiers: [], badge: "Must Try", desc: "Fizzy Fruit Soda", available: true },
  { id: "cs-f3", category: "coolers-shakes", name: "Green Apple Rush", price: 50, modifiers: [], desc: "Fizzy Fruit Soda", available: true },
  { id: "cs-f4", category: "coolers-shakes", name: "Blue Sparky Lemonade", price: 50, modifiers: [], desc: "Fizzy Fruit Soda", available: true },
  { id: "ms-1", category: "coolers-shakes", name: "Mango Milkshake", price: 90, modifiers: [], desc: "Fresh Fruits N' Classic Milkshake", available: true },
  { id: "ms-2", category: "coolers-shakes", name: "Banana Milkshake", price: 90, modifiers: [], desc: "Fresh Fruits N' Classic Milkshake", available: true },
  { id: "ms-3", category: "coolers-shakes", name: "Avocado Milkshake", price: 90, modifiers: [], desc: "Fresh Fruits N' Classic Milkshake", available: true },
  { id: "ms-4", category: "coolers-shakes", name: "Watermelon Milkshake", price: 90, modifiers: [], desc: "Fresh Fruits N' Classic Milkshake", available: true },
  { id: "ms-5", category: "coolers-shakes", name: "Vanilla Milkshake", price: 90, modifiers: [], desc: "Fresh Fruits N' Classic Milkshake", available: true },
  { id: "ms-6", category: "coolers-shakes", name: "Strawberry Milkshake", price: 90, modifiers: [], desc: "Fresh Fruits N' Classic Milkshake", available: true },
  { id: "ms-7", category: "coolers-shakes", name: "Blueberry Milkshake", price: 90, modifiers: [], desc: "Fresh Fruits N' Classic Milkshake", available: true },
  { id: "hh-1", category: "coolers-shakes", name: "Halo-Halo (Regular)", price: 120, modifiers: [], available: true },
  { id: "hh-2", category: "coolers-shakes", name: "Halo-Halo (Double Scooped)", price: 130, modifiers: [], available: true },

  // Tambayan Wings
  { id: "wg-1", category: "wings", name: "Wings Combo Meal", price: 149, modifiers: ["wingFlavorSingle", "comboDrink", "wingAddons"], badge: "Value Meal", desc: "2-3 pcs flavored chicken, 1 cup steamed white rice & glass of drink of your choice.", available: true },
  { id: "wg-2", category: "wings", name: "8 Pieces Wings Platter", price: 360, modifiers: ["wingFlavorMulti", "wingAddons"], desc: "Pick up to 1-3 flavor combinations.", available: true },
  { id: "wg-3", category: "wings", name: "15 Pieces Wings Platter", price: 600, modifiers: ["wingFlavorMulti", "wingAddons"], badge: "Barkada", desc: "Pick up to 1-3 flavor combinations.", available: true },
  { id: "wg-4", category: "wings", name: "Extra Cup of Rice", price: 15, modifiers: [], available: true },
  { id: "wg-5", category: "wings", name: "Extra Glass of Drink", price: 15, modifiers: ["comboDrink"], available: true },

  // Silogs & Meals
  { id: "sm-1", category: "silogs-meals", name: "Pork Tapsilog", price: 120, modifiers: [], available: true },
  { id: "sm-2", category: "silogs-meals", name: "Beef Tapsilog", price: 120, modifiers: [], available: true },
  { id: "sm-3", category: "silogs-meals", name: "Hotsilog", price: 100, modifiers: [], available: true },
  { id: "sm-4", category: "silogs-meals", name: "Longsilog", price: 100, modifiers: [], available: true },
  { id: "sm-5", category: "silogs-meals", name: "Cornsilog", price: 100, modifiers: [], available: true },
  { id: "sm-6", category: "silogs-meals", name: "Spamsilog", price: 100, modifiers: [], available: true },
  { id: "sm-7", category: "silogs-meals", name: "Sizzling Sisig", price: 169, modifiers: [], available: true },
  { id: "sm-8", category: "silogs-meals", name: "Sizzling Sisig w/ Egg", price: 179, modifiers: [], badge: "Featured", available: true },
  { id: "sm-9", category: "silogs-meals", name: "Bicol Express", price: 169, modifiers: [], available: true },

  // Bites, Korean Bites & Snacks
  { id: "bt-1", category: "bites-snacks", name: "Siomai (1 pc)", price: 10, modifiers: [], desc: "Pika Pika - ₱10 each", available: true },
  { id: "bt-2", category: "bites-snacks", name: "Squid Roll (1 pc)", price: 10, modifiers: [], desc: "Pika Pika - ₱10 each", available: true },
  { id: "bt-3", category: "bites-snacks", name: "Squid Ball (1 pc)", price: 10, modifiers: [], desc: "Pika Pika - ₱10 each", available: true },
  { id: "bt-4", category: "bites-snacks", name: "Fish Ball (1 pc)", price: 10, modifiers: [], desc: "Pika Pika - ₱10 each", available: true },
  { id: "bt-5", category: "bites-snacks", name: "Tempura (1 pc)", price: 10, modifiers: [], desc: "Pika Pika - ₱10 each", available: true },
  { id: "bt-6", category: "bites-snacks", name: "Kikiam (1 pc)", price: 10, modifiers: [], desc: "Pika Pika - ₱10 each", available: true },
  { id: "kr-1", category: "bites-snacks", name: "Cheese Tteokbokki", price: 130, modifiers: [], desc: "Korean Bites", available: true },
  { id: "kr-2", category: "bites-snacks", name: "Cheese Ramen", price: 130, modifiers: [], desc: "Korean Bites", available: true },
  { id: "kr-3", category: "bites-snacks", name: "Buldak Carbonara", price: 140, modifiers: [], desc: "Korean Bites", available: true },
  { id: "kr-4", category: "bites-snacks", name: "Buldak Cream Carbonara", price: 140, modifiers: [], desc: "Korean Bites", available: true },
  { id: "kr-5", category: "bites-snacks", name: "Buldak Sweet N Spicy", price: 140, modifiers: [], desc: "Korean Bites", available: true },
  { id: "kr-6", category: "bites-snacks", name: "Buldak Cheese", price: 140, modifiers: [], desc: "Korean Bites", available: true },
  { id: "sn-1", category: "bites-snacks", name: "French Fries", price: 70, modifiers: ["friesFlavor"], desc: "Original with Ketchup Dip, Cheese, BBQ, or Sour Cream", available: true },
  { id: "sn-2", category: "bites-snacks", name: "Burger", price: 35, modifiers: [], available: true },
  { id: "sn-3", category: "bites-snacks", name: "Burger w/ Egg", price: 45, modifiers: [], available: true },
  { id: "sn-4", category: "bites-snacks", name: "Burger w/ Cheese N Egg", price: 70, modifiers: [], available: true },
  { id: "sn-5", category: "bites-snacks", name: "Burger Overload", price: 80, modifiers: [], available: true },

  // Canned & Bottled Beverages
  { id: "bv-1", category: "beverages", name: "Coke", price: 50, modifiers: [], available: true },
  { id: "bv-2", category: "beverages", name: "Coke Zero", price: 50, modifiers: [], available: true },
  { id: "bv-3", category: "beverages", name: "350 ml Water", price: 20, modifiers: [], available: true },
  { id: "bv-4", category: "beverages", name: "Calli", price: 65, modifiers: [], available: true },
  { id: "bv-5", category: "beverages", name: "Red Horse Canned", price: 65, modifiers: [], available: true },

  // Spirits (Per Shot)
  { id: "sp-1", category: "spirits", name: "Bacardi Gold (Shot)", price: 40, modifiers: [], available: true },
  { id: "sp-2", category: "spirits", name: "Absolut Vodka (Shot)", price: 45, modifiers: [], available: true },
  { id: "sp-3", category: "spirits", name: "Fortunela (Shot)", price: 20, modifiers: [], available: true },
  { id: "sp-4", category: "spirits", name: "Arbor Mist (Shot)", price: 45, modifiers: [], available: true },
  { id: "sp-5", category: "spirits", name: "Laika (Shot)", price: 15, modifiers: [], available: true },
  { id: "sp-6", category: "spirits", name: "Fontana Sweet Red (Shot)", price: 55, modifiers: [], available: true },
  { id: "sp-7", category: "spirits", name: "Tia Maria (Shot)", price: 55, modifiers: [], available: true },
  { id: "sp-8", category: "spirits", name: "Jose Cuervo (Shot)", price: 66, modifiers: [], available: true },
  { id: "sp-9", category: "spirits", name: "Johnnie Walker Black Label (Shot)", price: 95, modifiers: [], available: true },
  { id: "sp-10", category: "spirits", name: "Johnnie Walker Red (Shot)", price: 70, modifiers: [], available: true },
  { id: "sp-11", category: "spirits", name: "Jack Daniel's (Shot)", price: 70, modifiers: [], available: true },
  { id: "sp-12", category: "spirits", name: "Johnnie Walker Double Black (Shot)", price: 105, modifiers: [], available: true },
  { id: "sp-13", category: "spirits", name: "Fundador Exclusivo (Shot)", price: 160, modifiers: [], available: true },
  { id: "sp-14", category: "spirits", name: "Johnnie Walker Aged (Shot)", price: 45, modifiers: [], available: true },
  { id: "sp-15", category: "spirits", name: "Woodbridge Cabernet Sauvignon (Shot)", price: 50, modifiers: [], available: true },
  { id: "sp-16", category: "spirits", name: "Yellow Tail (Shot)", price: 60, modifiers: [], available: true },
  { id: "sp-17", category: "spirits", name: "Four Roses (Shot)", price: 60, modifiers: [], available: true },
  { id: "sp-18", category: "spirits", name: "Tanqueray London Dry Gin (Shot)", price: 130, modifiers: [], available: true },
  { id: "sp-19", category: "spirits", name: "Tequila Rose (Shot)", price: 60, modifiers: [], available: true },
  { id: "sp-20", category: "spirits", name: "Baileys (Shot)", price: 50, modifiers: [], available: true },
  { id: "sp-21", category: "spirits", name: "Johnnie Walker Blonde (Shot)", price: 60, modifiers: [], available: true },
  { id: "sp-22", category: "spirits", name: "Johnnie Walker Green Label (Shot)", price: 165, modifiers: [], available: true },
  { id: "sp-23", category: "spirits", name: "Bacardi White (Shot)", price: 40, modifiers: [], available: true },
  { id: "sp-24", category: "spirits", name: "Russian Standard Vodka (Shot)", price: 50, modifiers: [], available: true },
  { id: "sp-25", category: "spirits", name: "Captain Morgan (Shot)", price: 30, modifiers: [], available: true },
  { id: "sp-26", category: "spirits", name: "Scottish Legacy (Shot)", price: 30, modifiers: [], available: true },
  { id: "sp-27", category: "spirits", name: "Dewar's (Shot)", price: 90, modifiers: [], available: true },
  { id: "sp-28", category: "spirits", name: "Canadian Club (Shot)", price: 55, modifiers: [], available: true },
  { id: "sp-29", category: "spirits", name: "Obikwa Merlot (Shot)", price: 25, modifiers: [], available: true },
  { id: "sp-30", category: "spirits", name: "Cossack Vodka (Shot)", price: 15, modifiers: [], available: true },
  { id: "sp-31", category: "spirits", name: "Benchmark (Shot)", price: 55, modifiers: [], available: true },
  { id: "sp-32", category: "spirits", name: "Smirnoff Vodka (Shot)", price: 45, modifiers: [], available: true },
  { id: "sp-33", category: "spirits", name: "Paul Madison (Shot)", price: 30, modifiers: [], available: true },
  { id: "sp-34", category: "spirits", name: "Bacardi Black (Shot)", price: 50, modifiers: [], available: true },
  { id: "sp-35", category: "spirits", name: "VAT 69 (Shot)", price: 25, modifiers: [], available: true },
  { id: "sp-36", category: "spirits", name: "Rare J&B (Shot)", price: 45, modifiers: [], available: true }
];

// Takeout Box Fee Rule: +₱10 per Takeout order whenever the order contains non-drink food items (₱0 for drinks-only)
window.TAMBAYAN_TAKEOUT_BOX_FEE = 10;
window.TAMBAYAN_FOOD_CATEGORIES = ["wings", "silogs-meals", "bites-snacks"];

// Normalize any modifier group (built-in ID object or custom per-item group) into a uniform shape
window.normalizeTambayanModGroup = function (grp, fallbackIdx) {
  if (!grp || !Array.isArray(grp.options)) return null;
  const opts = grp.options
    .filter((o) => o && String(o.name || "").trim() !== "")
    .map((o) => ({
      name: String(o.name).trim(),
      price: Number(o.price) || 0
    }));
  if (opts.length === 0) return null;
  const type = grp.type === "multi" ? "multi" : "single";
  const required = grp.required !== undefined
    ? Boolean(grp.required)
    : (type === "single" ? true : (Number(grp.min) || 0) > 0);
  const min = type === "single"
    ? (required ? 1 : 0)
    : Math.max(0, Math.min(opts.length, Number(grp.min) || (required ? 1 : 0)));
  const rawMax = Number(grp.max);
  const max = type === "single"
    ? 1
    : (rawMax > 0 ? Math.max(min || 1, rawMax) : 0);
  const defName = String(grp.defaultOption || "").trim();
  const hasDef = defName && opts.some((o) => o.name === defName);
  const defaultOption = type === "single"
    ? (hasDef ? defName : (required ? opts[0].name : ""))
    : "";
  return {
    id: String(grp.id || ("cgrp_" + (fallbackIdx || 1))),
    label: String(grp.label || "Choose Option").trim() || "Choose Option",
    type,
    required,
    min,
    max,
    defaultOption,
    options: opts
  };
};

window.getTambayanItemModifiers = function (item) {
  if (!item) return [];
  if (Array.isArray(item.customModifiers)) {
    return item.customModifiers
      .map((g, idx) => window.normalizeTambayanModGroup(g, idx + 1))
      .filter(Boolean);
  }
  const map = window.TAMBAYAN_MODIFIER_GROUPS || {};
  return (Array.isArray(item.modifiers) ? item.modifiers : [])
    .map((gId, idx) => window.normalizeTambayanModGroup(map[gId], idx + 1))
    .filter(Boolean);
};

// Built-in categories can also be renamed/customized/deleted via config/store.customCategories
window.TAMBAYAN_BUILTIN_CATEGORIES = window.TAMBAYAN_CATEGORIES.slice();
window.TAMBAYAN_BUILTIN_FOOD_CATEGORIES = window.TAMBAYAN_FOOD_CATEGORIES.slice();

window.applyTambayanCustomCategories = function (customList) {
  const entries = Array.isArray(customList) ? customList : [];
  const byId = {};
  entries.forEach((c) => {
    if (c && c.id) byId[String(c.id)] = c;
  });

  const mergedBuiltins = [];
  window.TAMBAYAN_BUILTIN_CATEGORIES.forEach((b) => {
    if (b.id === "all") {
      mergedBuiltins.push(b);
      return;
    }
    const defaultIsFood = window.TAMBAYAN_BUILTIN_FOOD_CATEGORIES.indexOf(b.id) !== -1;
    const ov = byId[b.id];
    if (ov && ov.deleted) return;
    if (ov) {
      mergedBuiltins.push({
        id: b.id,
        name: String(ov.name || b.name),
        icon: ov.icon !== undefined ? (ov.icon || "🍽️") : b.icon,
        isFood: ov.isFood !== undefined ? Boolean(ov.isFood) : defaultIsFood,
        builtin: true,
        customized: true
      });
    } else {
      mergedBuiltins.push({
        id: b.id,
        name: b.name,
        icon: b.icon,
        isFood: defaultIsFood,
        builtin: true
      });
    }
  });

  const builtinIds = window.TAMBAYAN_BUILTIN_CATEGORIES.map((c) => c.id);
  const seen = {};
  const customs = entries
    .filter((c) => {
      if (!c || !c.id || !c.name || c.deleted || builtinIds.indexOf(String(c.id)) !== -1 || seen[c.id]) return false;
      seen[c.id] = true;
      return true;
    })
    .map((c) => ({
      id: String(c.id),
      name: String(c.name),
      icon: c.icon || "🍽️",
      isFood: Boolean(c.isFood),
      custom: true
    }));

  window.TAMBAYAN_CATEGORIES = mergedBuiltins.concat(customs);
  window.TAMBAYAN_FOOD_CATEGORIES = window.TAMBAYAN_CATEGORIES
    .filter((c) => c.id !== "all" && c.isFood)
    .map((c) => c.id);
};
window.applyTambayanCustomCategories([]);

window.itemNeedsTakeoutBox = function (entry, catalog) {
  if (!entry) return false;
  if (entry.itemId === "wg-5" || entry.id === "wg-5" || /glass of drink/i.test(entry.name || "")) {
    return false;
  }
  let cat = entry.category || "";
  if (!cat && Array.isArray(catalog)) {
    const found = catalog.find((m) => m.id === (entry.itemId || entry.id) || m.name === entry.name);
    if (found) cat = found.category || "";
  }
  return window.TAMBAYAN_FOOD_CATEGORIES.indexOf(cat) !== -1;
};

window.computeTakeoutBoxFee = function (cartItems, orderType, catalog) {
  if (orderType !== "Takeout" || !Array.isArray(cartItems) || cartItems.length === 0) return 0;
  const hasFood = cartItems.some((c) => (Number(c.qty) || 0) > 0 && window.itemNeedsTakeoutBox(c, catalog));
  return hasFood ? window.TAMBAYAN_TAKEOUT_BOX_FEE : 0;
};

window.upgradeTambayanMenuDefaults = function (list) {
  let changed = false;
  if (!Array.isArray(list)) return changed;
  list.forEach((it) => {
    if (it && it.id === "sn-1" && it.desc === "BBQ, Sour Cream, or Cheese") {
      it.desc = "Original with Ketchup Dip, Cheese, BBQ, or Sour Cream";
      changed = true;
    }
  });
  return changed;
};

// Safe Mock Preview Mode (?mock=1) — lets staff/owner inspect changes with sample Google Sheets data without touching live Firebase
window.TAMBAYAN_IS_MOCK = (function () {
  try {
    return new URLSearchParams(window.location.search).get("mock") === "1";
  } catch (e) {
    return false;
  }
})();

// Sample Google Sheets "Best Sellers" rows used ONLY when ?mock=1 is active so every category can be inspected & tested
window.TAMBAYAN_MOCK_SHEETS_BEST_SELLERS = [
  { name: "Spanish Latte", qty: 42, rev: 6678 },
  { name: "Caramel Macchiato", qty: 38, rev: 5662 },
  { name: "Wings Combo Meal", qty: 34, rev: 5066 },
  { name: "8 Pieces Wings Platter", qty: 29, rev: 10440 },
  { name: "Sizzling Sisig w/ Egg", qty: 31, rev: 5549 },
  { name: "Pork Tapsilog", qty: 27, rev: 3240 },
  { name: "Matcha Latte", qty: 26, rev: 4940 },
  { name: "Strawberry Matcha", qty: 23, rev: 4830 },
  { name: "Latte", qty: 25, rev: 3475 },
  { name: "Americano", qty: 22, rev: 2838 },
  { name: "Salted Caramel Sky", qty: 24, rev: 2376 },
  { name: "Pink Strawberry Cloud", qty: 21, rev: 2079 },
  { name: "French Fries", qty: 30, rev: 2100 },
  { name: "Buldak Carbonara", qty: 26, rev: 3640 },
  { name: "Cookies and Cream Frappe", qty: 20, rev: 3800 },
  { name: "Lotus Biscoff Frappe", qty: 18, rev: 3420 },
  { name: "Milosaurus", qty: 19, rev: 2375 },
  { name: "Biscoff Milk", qty: 16, rev: 2240 },
  { name: "Mango Milkshake", qty: 22, rev: 1980 },
  { name: "Blueberry Burst", qty: 19, rev: 950 },
  { name: "Coke Zero", qty: 18, rev: 900 },
  { name: "Coke", qty: 15, rev: 750 },
  { name: "Jose Cuervo (Shot)", qty: 14, rev: 924 },
  { name: "Jack Daniel's (Shot)", qty: 11, rev: 770 }
];

window.isLegacyBestSellerBadge = function (badge) {
  return /^best\s*seller$/i.test(String(badge || "").trim());
};

// Compute #1 Best Selling item per category using the exact Google Sheets "Best Sellers" ranking (Units Sold desc, then Gross Sales desc)
window.computeTambayanBestSellers = function (menuItems, opts) {
  const catalog = Array.isArray(menuItems) ? menuItems : [];
  const options = opts || {};
  const sheetsRows = Array.isArray(options.sheetsBestSellers) ? options.sheetsBestSellers : [];
  const orderList = Array.isArray(options.orders) ? options.orders : [];
  const precomputed = options.syncedByCategory && typeof options.syncedByCategory === "object"
    ? options.syncedByCategory
    : null;

  // Lookup maps from order/Sheets item names -> catalog item IDs
  const byId = {};
  const byLowerName = {};
  const byBaseName = {};
  catalog.forEach((it) => {
    if (!it || !it.id) return;
    byId[it.id] = it;
    const low = String(it.name || "").trim().toLowerCase();
    if (low) byLowerName[low] = it;
    const stripped = low.replace(/\s*\([^)]*\)\s*$/, "").trim();
    if (stripped) {
      if (!byBaseName[stripped]) byBaseName[stripped] = [];
      byBaseName[stripped].push(it);
    }
  });

  function resolveCatalogItem(itemId, rawName) {
    if (itemId && byId[itemId]) return byId[itemId];
    const low = String(rawName || "").trim().toLowerCase();
    if (!low) return null;
    if (byLowerName[low]) return byLowerName[low];
    const candidates = byBaseName[low];
    if (candidates && candidates.length > 0) return candidates[0];
    return null;
  }

  const statsById = {};
  function addStat(item, qty, rev) {
    if (!item || !item.id) return;
    const q = Number(qty) || 0;
    const r = Number(rev) || 0;
    if (q <= 0 && r <= 0) return;
    if (!statsById[item.id]) statsById[item.id] = { qty: 0, rev: 0 };
    statsById[item.id].qty += q;
    statsById[item.id].rev += r;
  }

  sheetsRows.forEach((row) => {
    if (!row) return;
    const matched = resolveCatalogItem(row.itemId, row.name);
    if (matched) addStat(matched, row.qty, row.rev);
  });

  orderList.forEach((ord) => {
    if (!ord || ord.status === "voided" || ord.status === "declined" || ord.status === "pending_verification") return;
    (ord.items || []).forEach((line) => {
      if (!line) return;
      const matched = resolveCatalogItem(line.itemId, line.name);
      const q = Number(line.qty) || 0;
      const r = q * (Number(line.unitPrice) || 0);
      if (matched) addStat(matched, q, r);
    });
  });

  const byCategory = {};
  const bestSellerIds = {};
  const hasCountedStats = Object.keys(statsById).length > 0;

  if (hasCountedStats) {
    const grouped = {};
    catalog.forEach((it) => {
      if (!it || !it.category || it.category === "all") return;
      if (!grouped[it.category]) grouped[it.category] = [];
      grouped[it.category].push(it);
    });

    Object.keys(grouped).forEach((catId) => {
      const catItems = grouped[catId];
      const primaryPool = catItems.filter((it) => !/^extra\s+(cup|glass)\b/i.test(String(it.name || "").trim()));
      const pool = primaryPool.length > 0 ? primaryPool : catItems;
      const withSales = pool
        .filter((it) => statsById[it.id] && statsById[it.id].qty > 0)
        .sort((a, b) => {
          const sa = statsById[a.id];
          const sb = statsById[b.id];
          if (sb.qty !== sa.qty) return sb.qty - sa.qty;
          if (sb.rev !== sa.rev) return sb.rev - sa.rev;
          return (b.available ? 1 : 0) - (a.available ? 1 : 0);
        });

      if (withSales.length > 0) {
        const win = withSales[0];
        const st = statsById[win.id];
        byCategory[catId] = {
          itemId: win.id,
          name: win.name,
          category: catId,
          qty: st.qty,
          rev: Math.round(st.rev * 100) / 100
        };
        bestSellerIds[win.id] = catId;
      }
    });
  } else if (precomputed) {
    Object.keys(precomputed).forEach((catId) => {
      const entry = precomputed[catId];
      if (!entry) return;
      const matched = resolveCatalogItem(entry.itemId, entry.name);
      if (matched && matched.category === catId) {
        byCategory[catId] = {
          itemId: matched.id,
          name: matched.name,
          category: catId,
          qty: Number(entry.qty) || 0,
          rev: Number(entry.rev) || 0
        };
        bestSellerIds[matched.id] = catId;
      }
    });
  }

  return {
    byCategory,
    bestSellerIds,
    isBestSeller(item) {
      if (!item) return false;
      if (item.id && bestSellerIds[item.id]) return true;
      const catWin = item.category && byCategory[item.category];
      return Boolean(catWin && (catWin.itemId === item.id || String(catWin.name || "").toLowerCase() === String(item.name || "").toLowerCase()));
    }
  };
};

// Smart Cross-Category Menu Search (multi-word, category-aware, modifier-aware & typo-tolerant)
(function () {
  function normText(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/['’`]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function compactText(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "");
  }

  function isWithinOneEdit(a, b) {
    const la = a.length;
    const lb = b.length;
    if (Math.abs(la - lb) > 1) return false;
    let i = 0;
    let j = 0;
    let edits = 0;
    while (i < la && j < lb) {
      if (a[i] === b[j]) {
        i++;
        j++;
      } else {
        edits++;
        if (edits > 1) return false;
        // Adjacent transposition (e.g. "amerciano" -> "americano")
        if (i + 1 < la && j + 1 < lb && a[i] === b[j + 1] && a[i + 1] === b[j]) {
          i += 2;
          j += 2;
        } else if (la > lb) {
          i++;
        } else if (lb > la) {
          j++;
        } else {
          i++;
          j++;
        }
      }
    }
    if (i < la || j < lb) edits++;
    return edits <= 1;
  }

  window.searchTambayanMenu = function (items, rawQuery, categories, bestSellerInfo) {
    const list = Array.isArray(items) ? items : [];
    const qNorm = normText(rawQuery);
    const qCompact = compactText(rawQuery);
    if (!qNorm) {
      return { active: false, items: list, scoreMap: {} };
    }

    const tokens = qNorm.split(" ").filter(Boolean);
    const catMap = {};
    (Array.isArray(categories) ? categories : window.TAMBAYAN_CATEGORIES || []).forEach((c) => {
      if (c && c.id) catMap[c.id] = c;
    });
    const modGroups = window.TAMBAYAN_MODIFIER_GROUPS || {};

    const scored = [];
    const scoreMap = {};

    list.forEach((item, idx) => {
      if (!item) return;
      const nameNorm = normText(item.name);
      const nameCompact = compactText(item.name);
      const nameWords = nameNorm ? nameNorm.split(" ") : [];

      const catObj = catMap[item.category];
      const catNorm = catObj ? normText(catObj.name) : normText(item.category);
      const catCompact = catObj ? compactText(catObj.name) : compactText(item.category);
      const catWords = catNorm ? catNorm.split(" ") : [];

      const descNorm = normText(item.desc);
      const isBest = Boolean(bestSellerInfo && bestSellerInfo.isBestSeller && bestSellerInfo.isBestSeller(item));
      const badgeNorm = !window.isLegacyBestSellerBadge(item.badge) ? normText(item.badge) : "";
      const extraNorm = [badgeNorm, isBest ? "best seller bestseller top popular favorite" : ""].filter(Boolean).join(" ");

      const modTexts = [];
      window.getTambayanItemModifiers(item).forEach((grp) => {
        if (!grp || !Array.isArray(grp.options)) return;
        if (grp.label) modTexts.push(normText(grp.label));
        grp.options.forEach((o) => {
          if (o && o.name) modTexts.push(normText(o.name));
        });
      });
      const modsNorm = modTexts.join(" ");

      let totalScore = 0;
      for (let t = 0; t < tokens.length; t++) {
        const tok = tokens[t];
        let tokScore = 0;

        if (nameWords[0] === tok) tokScore = 130;
        else if (nameWords.includes(tok)) tokScore = 115;
        else if (nameWords[0] && nameWords[0].startsWith(tok)) tokScore = 100;
        else if (nameWords.some((w) => w.startsWith(tok))) tokScore = 88;
        else if (nameNorm.includes(tok) || (tok.length >= 3 && nameCompact.includes(tok))) tokScore = 70;
        else if (catWords.some((w) => w.startsWith(tok)) || (tok.length >= 3 && catCompact.includes(tok))) tokScore = 48;
        else if (descNorm.includes(tok) || extraNorm.includes(tok)) tokScore = 38;
        else if (modsNorm.includes(tok)) tokScore = 30;
        else if (tok.length >= 4) {
          if (nameWords.some((w) => w.length >= 4 && isWithinOneEdit(tok, w))) tokScore = 54;
          else if (catWords.some((w) => w.length >= 4 && isWithinOneEdit(tok, w))) tokScore = 32;
        }

        if (tokScore === 0) {
          totalScore = 0;
          break;
        }
        totalScore += tokScore;
      }

      if (totalScore <= 0) return;

      if (nameNorm === qNorm || nameCompact === qCompact) totalScore += 220;
      else if (nameNorm.startsWith(qNorm) || (qCompact.length >= 3 && nameCompact.startsWith(qCompact))) totalScore += 140;
      else if (nameNorm.includes(qNorm) || (qCompact.length >= 3 && nameCompact.includes(qCompact))) totalScore += 80;

      if (item.available !== false) totalScore += 12;
      if (isBest) totalScore += 6;

      scoreMap[item.id] = totalScore;
      scored.push({ item, score: totalScore, idx });
    });

    scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
    return {
      active: true,
      items: scored.map((s) => s.item),
      scoreMap
    };
  };
})();
