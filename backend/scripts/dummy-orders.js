// LOCAL DEVELOPMENT ONLY. Fills the local SQLite file with dummy coupon orders, so the
// Influencer Performance page (Customer Orders table, City × Category matrix, 0–7 / 8–14 /
// 15–30 / 31+ Days columns) has enough data to look at.
//
//   npm run dummy-orders            add dummy orders (run again to add more)
//   npm run dummy-orders -- --remove   delete every dummy order again
//
// What it does: adds ORDERS_PER_CAMPAIGN orders to every campaign with a Live Date and a coupon code, ordered
//     0–45 days after the Live Date (never after its Coupon End Date), with a mix of cities
//     (including "delhi " / "MUMBAI" spellings and blanks), categories (including blanks),
//     statuses and payment sources.
// Dummy orders have an order_id starting with "DUMMY-"; --remove deletes exactly those.
// Reads backend/data/brand_workspace.db (or DB_PATH). Never point DB_PATH at real data.
import { openDatabase, DEFAULT_DB_PATH } from "../src/db/index.js";

const ORDERS_PER_CAMPAIGN = 40;
const DUMMY_PREFIX = "DUMMY-";

// Weighted lists: an item listed twice comes up twice as often.
const CITIES = ["Delhi", "Delhi", "Delhi", "Mumbai", "Mumbai", "Bengaluru", "Bengaluru", "Gurugram", "Noida",
  "Pune", "Hyderabad", "Kolkata", "Chandigarh", "Jaipur", "delhi ", "MUMBAI", ""];
const CATEGORIES = ["Female Spa", "Female Spa", "Male Spa", "Female Hydra", "Male Hydra", "Korean Hydraglo Facial",
  "LHR", "Male LHR", "Beauty", "Beauty", "Beauty", ""];
const STATUSES = ["ORDER COMPLETED", "ORDER COMPLETED", "ORDER COMPLETED", "ORDER FEEDBACK DONE", "ORDER FEEDBACK DONE",
  "ORDER_COMPLETED", "NEW ORDER", "ORDER ASSIGN TO SERVICE PROVIDER", "START JOB",
  "CANCELLED CR", "CANCELLED By Agent", "CANCEL WB/DUPLICATE/TESTING"];
const PAYMENTS = ["UPI", "UPI", "Card", "Wallet", "paylater", "paylater"];
const FIRST_NAMES = ["Aarti", "Bhavna", "Charu", "Deepa", "Esha", "Garima", "Hina", "Jyoti", "Komal", "Lata",
  "Mansi", "Nidhi", "Payal", "Ritu", "Sakshi", "Tanya", "Urvashi", "Vani", "Yamini", "Zoya"];
const LAST_NAMES = ["Agarwal", "Bhatia", "Chopra", "Dutta", "Gill", "Jain", "Kapoor", "Mehta", "Pillai", "Sethi"];

// Same numbers on every run, so two people running it see the same data.
let state = 20261128;
const random = () => ((state = (state * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (list) => list[Math.floor(random() * list.length)];
const pad = (n) => String(n).padStart(2, "0");
const addDays = (isoDate, days) => {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const db = openDatabase().raw;

if (process.argv.includes("--remove")) {
  const { changes } = db.prepare("DELETE FROM orders WHERE order_id LIKE ?").run(`${DUMMY_PREFIX}%`);
  console.log(`Removed ${changes} dummy orders from ${DEFAULT_DB_PATH}.`);
  process.exit(0);
}

const now = new Date().toISOString();
db.exec("BEGIN");
try {
  // Existing orders are never changed: the script only adds rows, so --remove undoes it fully.
  const campaigns = db.prepare(`SELECT id, coupon_code, live_date, coupon_end_date FROM influencer_campaigns
    WHERE live_date IS NOT NULL AND live_date <> '' AND coupon_code IS NOT NULL AND TRIM(coupon_code) <> ''`).all();
  const next = db.prepare("SELECT COUNT(*) AS n FROM orders WHERE order_id LIKE ?").get(`${DUMMY_PREFIX}%`).n;
  const insert = db.prepare(`INSERT INTO orders (coupon_code, order_id, customer_name, user_id, mobile, order_date, booking_date,
      order_status, city, category, payment_source, action_type, reason, feedback, additional_comment,
      created_at, created_by, modified_at, modified_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL)`);
  let added = 0;
  for (const c of campaigns) {
    // Days 0–45 after the Live Date (so every day bucket gets orders), never past the Coupon End Date.
    const lastDay = c.coupon_end_date
      ? Math.min(45, Math.round((Date.parse(c.coupon_end_date) - Date.parse(c.live_date)) / 86400000))
      : 45;
    if (lastDay < 0) continue;
    for (let i = 0; i < ORDERS_PER_CAMPAIGN; i += 1) {
      const day = Math.floor(random() * random() * (lastDay + 1)); // more orders in the first days
      const orderDate = `${addDays(c.live_date, day)} ${pad(8 + Math.floor(random() * 14))}:${pad(Math.floor(random() * 60))}:00`;
      const status = pick(STATUSES);
      const cancelled = status.includes("CANCEL");
      insert.run(c.coupon_code, `${DUMMY_PREFIX}${next + added + 1}`, `${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`,
        `U-${100000 + Math.floor(random() * 900000)}`, `9${Math.floor(100000000 + random() * 900000000)}`,
        orderDate, addDays(orderDate.slice(0, 10), Math.floor(random() * 4)), status, pick(CITIES), pick(CATEGORIES),
        pick(PAYMENTS), cancelled ? "Cancelled by customer" : "", cancelled ? "Plans changed" : "",
        status === "ORDER FEEDBACK DONE" ? "Good experience." : "", "", now, now);
      added += 1;
    }
  }
  db.exec("COMMIT");
  console.log(`${DEFAULT_DB_PATH}: added ${added} dummy orders `
    + `(${campaigns.length} campaigns × ${ORDERS_PER_CAMPAIGN}). Remove them with: npm run dummy-orders -- --remove`);
} catch (error) {
  db.exec("ROLLBACK");
  throw error;
}
