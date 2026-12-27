// Tambayan Cafe - Digitized Menu Data (Extracted from uploaded menu photos)
// Works offline across both POS (index.html) and Customer QR Menu (menu.html)

// Bump alongside CACHE_NAME in sw.js whenever deploying a new build
window.TAMBAYAN_APP_VERSION = "v1.26";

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
  { id: "cs-5", category: "coffee-specials", name: "Spanish Latte", price: 159, modifiers: ["temp"], badge: "Best Seller", available: true },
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

// Built-in categories are fixed; staff-created categories are stored in config/store.customCategories
// as [{ id, name, icon, isFood }] and merged in at runtime (POS + QR menu).
window.TAMBAYAN_BUILTIN_CATEGORIES = window.TAMBAYAN_CATEGORIES.slice();
window.TAMBAYAN_BUILTIN_FOOD_CATEGORIES = window.TAMBAYAN_FOOD_CATEGORIES.slice();

window.applyTambayanCustomCategories = function (customList) {
  const builtinIds = window.TAMBAYAN_BUILTIN_CATEGORIES.map((c) => c.id);
  const seen = {};
  const customs = (Array.isArray(customList) ? customList : []).filter((c) => {
    if (!c || !c.id || !c.name || builtinIds.indexOf(c.id) !== -1 || seen[c.id]) return false;
    seen[c.id] = true;
    return true;
  }).map((c) => ({ id: String(c.id), name: String(c.name), icon: c.icon || "🍽️", isFood: !!c.isFood, custom: true }));

  window.TAMBAYAN_CATEGORIES = window.TAMBAYAN_BUILTIN_CATEGORIES.concat(customs);
  window.TAMBAYAN_FOOD_CATEGORIES = window.TAMBAYAN_BUILTIN_FOOD_CATEGORIES.concat(
    customs.filter((c) => c.isFood).map((c) => c.id)
  );
};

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
