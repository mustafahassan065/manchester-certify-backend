const pool = require('../config/db');

async function seedServices() {
  const services = [
    { name: 'Energy Performance Certificate', code: 'EPC', description: 'EPC assessment', order: 1 },
    { name: 'Electrical Installation Condition Report', code: 'EICR', description: 'EICR inspection', order: 2 },
    { name: 'Floor Plan', code: 'FLOORPLAN', description: 'Professional floor plan', order: 3 },
    { name: 'Part L Air Leakage Testing', code: 'AIRTEST', description: 'Air pressure testing', order: 4 },
  ];

  for (const s of services) {
    const result = await pool.query(
      `INSERT INTO services (name, code, description, display_order)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
       RETURNING id, code`,
      [s.name, s.code, s.description, s.order]
    );
    const serviceId = result.rows[0].id;

    let tiers = [];
    if (s.code === 'EPC') {
      tiers = [
        { label: '1-2 Bedrooms / Standard', price: 60, order: 1 },
        { label: '3 Bedrooms / Standard', price: 70, order: 2 },
        { label: '4 Bedrooms / Standard', price: 80, order: 3 },
        { label: '5+ Bedrooms / Standard', price: 95, order: 4 },
      ];
    } else if (s.code === 'EICR') {
      tiers = [
        { label: '1-2 Bedrooms', price: 120, order: 1 },
        { label: '3-4 Bedrooms', price: 150, order: 2 },
        { label: '5+ Bedrooms', price: 180, order: 3 },
      ];
    } else if (s.code === 'FLOORPLAN') {
      tiers = [
        { label: 'Standard 2D Plan', price: 60, order: 1 },
        { label: '3D Rendered Plan', price: 90, order: 2 },
      ];
    } else if (s.code === 'AIRTEST') {
      tiers = [
        { label: 'Residential Property', price: 150, order: 1 },
        { label: 'Commercial Property', price: 250, order: 2 },
      ];
    }

    for (const t of tiers) {
      await pool.query(
        `INSERT INTO service_pricing (service_id, label, price, display_order)
         VALUES ($1,$2,$3,$4)
         ON CONFLICT (service_id, label) DO UPDATE SET price = EXCLUDED.price`,
        [serviceId, t.label, t.price, t.order]
      );
    }
  }

  console.log('✅ Services and pricing seeded.');
  process.exit(0);
}

seedServices();