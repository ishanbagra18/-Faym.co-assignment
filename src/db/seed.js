const crypto = require('crypto');
const { getDb, execute, execRaw } = require('./database');
const { createTables } = require('./schema');

/**
 * Seeds the database with sample users, brands, and sales for demo/testing.
 * Drops existing data first for a clean slate.
 */
async function seed() {
  // Initialize DB
  await getDb();

  // Create tables if they don't exist
  createTables();

  // Clear existing data (order matters due to foreign keys)
  execRaw(`DELETE FROM payout_transactions;`);
  execRaw(`DELETE FROM sales;`);
  execRaw(`DELETE FROM brands;`);
  execRaw(`DELETE FROM users;`);

  // --- Users ---
  const users = [
    { id: crypto.randomUUID(), name: 'Alice Johnson' },
    { id: crypto.randomUUID(), name: 'Bob Smith' },
    { id: crypto.randomUUID(), name: 'Charlie Brown' },
  ];

  for (const u of users) {
    execute('INSERT INTO users (id, name, withdrawable_balance) VALUES (?, ?, 0)', [u.id, u.name]);
  }

  // --- Brands ---
  const brands = [
    { id: crypto.randomUUID(), name: 'Brand Alpha' },
    { id: crypto.randomUUID(), name: 'Brand Beta' },
  ];

  for (const b of brands) {
    execute('INSERT INTO brands (id, name) VALUES (?, ?)', [b.id, b.name]);
  }

  // --- Sales ---
  const sales = [
    { userId: users[0].id, brandId: brands[0].id, earning: 1000.00 },
    { userId: users[0].id, brandId: brands[1].id, earning: 2500.00 },
    { userId: users[1].id, brandId: brands[0].id, earning: 500.00 },
    { userId: users[1].id, brandId: brands[1].id, earning: 1500.00 },
    { userId: users[2].id, brandId: brands[0].id, earning: 3000.00 },
    { userId: users[2].id, brandId: brands[1].id, earning: 750.00 },
  ];

  for (const s of sales) {
    execute(
      "INSERT INTO sales (id, user_id, brand_id, earning, status, created_at) VALUES (?, ?, ?, ?, 'pending', datetime('now'))",
      [crypto.randomUUID(), s.userId, s.brandId, s.earning]
    );
  }

  console.log('✅ Database seeded successfully!');
  console.log(`   Users: ${users.length}`);
  console.log(`   Brands: ${brands.length}`);
  console.log(`   Sales: ${sales.length}`);
  console.log('');
  console.log('Users:');
  users.forEach(u => console.log(`   ${u.name} → ${u.id}`));
  console.log('Brands:');
  brands.forEach(b => console.log(`   ${b.name} → ${b.id}`));
}

// Run directly if called via `node src/db/seed.js`
if (require.main === module) {
  seed().then(() => process.exit(0)).catch(err => {
    console.error('Seed failed:', err);
    process.exit(1);
  });
}

module.exports = { seed };
