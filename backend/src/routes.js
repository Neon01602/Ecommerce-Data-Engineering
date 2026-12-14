const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('./db');
const { authenticate, requireAdmin, authenticateEtl } = require('./middleware');

const router = express.Router();
const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const event = (client, type, id, payload, eventType = type) => client.query(
  'INSERT INTO event_outbox (aggregate_type, aggregate_id, event_type, payload) VALUES ($1,$2,$3,$4)',
  [type, id, eventType, JSON.stringify(payload)]
);

router.post('/auth/register', asyncRoute(async (req, res) => {
  const { full_name, email, password } = req.body;
  if (!full_name || !email || !password || password.length < 8) {
    return res.status(400).json({ success: false, message: 'Name, valid email and password (8+ chars) are required' });
  }
  const hash = await bcrypt.hash(password, 12);
  const result = await db.query(
    'INSERT INTO users(full_name,email,password_hash) VALUES($1,lower($2),$3) RETURNING id,full_name,email,role,created_at',
    [full_name.trim(), email.trim(), hash]
  );
  res.status(201).json({ success: true, user: result.rows[0] });
}));

router.post('/auth/login', asyncRoute(async (req, res) => {
  const { email, password } = req.body;
  const result = await db.query('SELECT * FROM users WHERE email=lower($1)', [email || '']);
  const user = result.rows[0];
  if (!user || !(await bcrypt.compare(password || '', user.password_hash))) {
    return res.status(401).json({ success: false, message: 'Invalid email or password' });
  }
  const token = jwt.sign({ id: user.id, role: user.role, email: user.email }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '1d' });
  res.json({ success: true, token, user: { id: user.id, full_name: user.full_name, email: user.email, role: user.role } });
}));

router.get('/auth/me', authenticate, asyncRoute(async (req, res) => {
  const r = await db.query('SELECT id,full_name,email,role,phone,created_at FROM users WHERE id=$1', [req.user.id]);
  res.json({ success: true, user: r.rows[0] || null });
}));

router.get('/categories', asyncRoute(async (_req, res) => {
  const r = await db.query('SELECT id,name,description FROM categories ORDER BY name');
  res.json({ success: true, data: r.rows });
}));

router.get('/products', asyncRoute(async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const q = String(req.query.q || '').slice(0, 100);
  const r = await db.query(
    `SELECT p.id,p.sku,p.name,p.description,p.base_price,p.current_price,p.image_url,
            p.category_id,c.name AS category_name,i.quantity_available
     FROM products p LEFT JOIN categories c ON c.id=p.category_id
     LEFT JOIN inventory i ON i.product_id=p.id
     WHERE p.is_active=true AND ($1='' OR p.name ILIKE '%' || $1 || '%' OR p.description ILIKE '%' || $1 || '%')
     ORDER BY p.created_at DESC LIMIT $2 OFFSET $3`, [q, limit, offset]
  );
  res.json({ success: true, data: r.rows, limit, offset });
}));

router.get('/cart', authenticate, asyncRoute(async (req, res) => {
  const c = await db.query("SELECT id FROM carts WHERE user_id=$1 AND status='active' ORDER BY created_at DESC LIMIT 1", [req.user.id]);
  if (!c.rowCount) return res.json({ success: true, cart: null, items: [] });
  const items = await db.query(
    'SELECT ci.id,ci.product_id,p.name,p.image_url,ci.quantity,ci.unit_price,(ci.quantity*ci.unit_price) AS line_total FROM cart_items ci JOIN products p ON p.id=ci.product_id WHERE ci.cart_id=$1',
    [c.rows[0].id]
  );
  res.json({ success: true, cart: c.rows[0], items: items.rows });
}));

router.post('/cart/items', authenticate, asyncRoute(async (req, res) => {
  const { product_id, quantity = 1 } = req.body;
  const qty = Number(quantity);
  if (!product_id || !Number.isInteger(qty) || qty < 1 || qty > 50) return res.status(400).json({ success: false, message: 'Valid product_id and quantity (1-50) required' });
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    let cart = await client.query("SELECT id FROM carts WHERE user_id=$1 AND status='active' FOR UPDATE", [req.user.id]);
    if (!cart.rowCount) cart = await client.query("INSERT INTO carts(user_id) VALUES($1) RETURNING id", [req.user.id]);
    const p = await client.query('SELECT id,current_price FROM products WHERE id=$1 AND is_active=true', [product_id]);
    if (!p.rowCount) throw Object.assign(new Error('Product not found'), { status: 404 });
    const stock = await client.query('SELECT quantity_available FROM inventory WHERE product_id=$1', [product_id]);
    if (!stock.rowCount || stock.rows[0].quantity_available < qty) throw Object.assign(new Error('Insufficient inventory'), { status: 409 });
    await client.query(
      `INSERT INTO cart_items(cart_id,product_id,quantity,unit_price) VALUES($1,$2,$3,$4)
       ON CONFLICT(cart_id,product_id) DO UPDATE SET quantity=cart_items.quantity+EXCLUDED.quantity,unit_price=EXCLUDED.unit_price,updated_at=NOW()`,
      [cart.rows[0].id, product_id, qty, p.rows[0].current_price]
    );
    await client.query('UPDATE carts SET updated_at=NOW() WHERE id=$1', [cart.rows[0].id]);
    await event(client, 'cart', cart.rows[0].id, { cart_id: cart.rows[0].id, user_id: req.user.id, product_id, quantity: qty }, 'cart.item_added');
    await client.query('COMMIT');
    res.status(201).json({ success: true, cart_id: cart.rows[0].id });
  } catch (e) { await client.query('ROLLBACK'); throw e; }
  finally { client.release(); }
}));

router.post('/orders', authenticate, asyncRoute(async (req, res) => {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const cart = await client.query("SELECT id FROM carts WHERE user_id=$1 AND status='active' FOR UPDATE", [req.user.id]);
    if (!cart.rowCount) throw Object.assign(new Error('Active cart is empty'), { status: 400 });
    const items = await client.query(
      'SELECT ci.product_id,ci.quantity,p.name,p.current_price,i.quantity_available FROM cart_items ci JOIN products p ON p.id=ci.product_id JOIN inventory i ON i.product_id=p.id WHERE ci.cart_id=$1 FOR UPDATE OF i',
      [cart.rows[0].id]
    );
    if (!items.rowCount) throw Object.assign(new Error('Active cart is empty'), { status: 400 });
    const subtotal = items.rows.reduce((s, x) => s + Number(x.current_price) * x.quantity, 0);
    const order = await client.query(
      "INSERT INTO orders(user_id,cart_id,subtotal,total_amount,status) VALUES($1,$2,$3,$3,'placed') RETURNING *",
      [req.user.id, cart.rows[0].id, subtotal.toFixed(2)]
    );
    for (const item of items.rows) {
      if (item.quantity_available < item.quantity) throw Object.assign(new Error('Insufficient stock for ' + item.name), { status: 409 });
      await client.query('UPDATE inventory SET quantity_available=quantity_available-$1 WHERE product_id=$2', [item.quantity, item.product_id]);
      await client.query('INSERT INTO order_items(order_id,product_id,product_name,quantity,unit_price,line_total) VALUES($1,$2,$3,$4,$5,$6)',
        [order.rows[0].id,item.product_id,item.name,item.quantity,item.current_price,(Number(item.current_price)*item.quantity).toFixed(2)]);
    }
    // Demo payment only. Replace with a payment provider before accepting real payments.
    await client.query("INSERT INTO payments(order_id,status,amount,provider,method) VALUES($1,'succeeded',$2,'demo','simulated')", [order.rows[0].id, subtotal.toFixed(2)]);
    await client.query("INSERT INTO shipments(order_id,status) VALUES($1,'pending')", [order.rows[0].id]);
    await client.query("UPDATE carts SET status='converted',updated_at=NOW() WHERE id=$1", [cart.rows[0].id]);
    await event(client, 'order', order.rows[0].id, { order_id: order.rows[0].id, user_id: req.user.id, total_amount: subtotal, status: 'placed' }, 'order.placed');
    await client.query('COMMIT');
    res.status(201).json({ success: true, order: order.rows[0] });
  } catch (e) { await client.query('ROLLBACK'); throw e; }
  finally { client.release(); }
}));

router.get('/orders', authenticate, asyncRoute(async (req, res) => {
  const r = await db.query('SELECT o.id,o.status,o.subtotal,o.discount_amount,o.total_amount,o.currency,o.created_at,o.updated_at,s.status AS shipment_status,s.tracking_number FROM orders o LEFT JOIN shipments s ON s.order_id=o.id WHERE o.user_id=$1 ORDER BY o.created_at DESC LIMIT 100', [req.user.id]);
  res.json({ success: true, data: r.rows });
}));

router.get('/orders/:id', authenticate, asyncRoute(async (req, res) => {
  const r = await db.query('SELECT * FROM orders WHERE id=$1 AND user_id=$2', [req.params.id, req.user.id]);
  if (!r.rowCount) return res.status(404).json({ success: false, message: 'Order not found' });
  const items = await db.query('SELECT product_name,quantity,unit_price,line_total FROM order_items WHERE order_id=$1', [req.params.id]);
  const shipment = await db.query('SELECT * FROM shipments WHERE order_id=$1', [req.params.id]);
  const shipmentEvents = shipment.rowCount ? await db.query('SELECT status,location,notes,event_at FROM shipment_events WHERE shipment_id=$1 ORDER BY event_at DESC', [shipment.rows[0].id]) : { rows: [] };
  res.json({ success: true, order: r.rows[0], items: items.rows, shipment: shipment.rows[0] || null, shipment_events: shipmentEvents.rows });
}));

router.get('/admin/orders', authenticate, requireAdmin, asyncRoute(async (_req, res) => {
  const r = await db.query(`SELECT o.id,o.user_id,u.full_name,u.email,o.status,o.total_amount,o.currency,o.created_at,
    s.id AS shipment_id,s.status AS shipment_status,s.tracking_number,s.carrier
    FROM orders o JOIN users u ON u.id=o.user_id LEFT JOIN shipments s ON s.order_id=o.id
    ORDER BY o.created_at DESC LIMIT 200`);
  res.json({ success: true, data: r.rows });
}));

router.get('/admin/shipments', authenticate, requireAdmin, asyncRoute(async (_req, res) => {
  const r = await db.query(`SELECT s.id,s.order_id,s.status,s.carrier,s.tracking_number,s.estimated_delivery_at,
    s.delivered_at,s.created_at,u.full_name,u.email
    FROM shipments s JOIN orders o ON o.id=s.order_id JOIN users u ON u.id=o.user_id
    ORDER BY s.created_at DESC LIMIT 200`);
  res.json({ success: true, data: r.rows });
}));

router.get('/admin/summary', authenticate, requireAdmin, asyncRoute(async (_req, res) => {
  const r = await db.query(`SELECT (SELECT COUNT(*) FROM users WHERE role='customer') AS customers,
    (SELECT COUNT(*) FROM products) AS products,(SELECT COUNT(*) FROM orders) AS orders,
    (SELECT COALESCE(SUM(total_amount),0) FROM orders WHERE status <> 'cancelled') AS gross_sales,
    (SELECT COUNT(*) FROM inventory WHERE quantity_available <= reorder_level) AS low_stock`);
  res.json({ success: true, summary: r.rows[0] });
}));

router.patch('/admin/inventory/:productId', authenticate, requireAdmin, asyncRoute(async (req, res) => {
  const qty = Number(req.body.quantity_available);
  if (!Number.isInteger(qty) || qty < 0) return res.status(400).json({ success: false, message: 'quantity_available must be a non-negative integer' });
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const r = await client.query('UPDATE inventory SET quantity_available=$1 WHERE product_id=$2 RETURNING *', [qty, req.params.productId]);
    if (!r.rowCount) throw Object.assign(new Error('Inventory record not found'), { status: 404 });
    await event(client, 'inventory', r.rows[0].id, { inventory_id: r.rows[0].id, product_id: req.params.productId, quantity_available: qty }, 'inventory.quantity_changed');
    await client.query('COMMIT');
    res.json({ success: true, inventory: r.rows[0] });
  } catch (e) { await client.query('ROLLBACK'); throw e; }
  finally { client.release(); }
}));

router.patch('/admin/shipments/:id', authenticate, requireAdmin, asyncRoute(async (req, res) => {
  const allowed = ['pending','packed','dispatched','in_transit','out_for_delivery','delivered','delayed'];
  const { status, location, notes } = req.body;
  if (!allowed.includes(status)) return res.status(400).json({ success: false, message: 'Invalid shipment status' });
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const s = await client.query('UPDATE shipments SET status=$1,delivered_at=CASE WHEN $1=\'delivered\' THEN NOW() ELSE delivered_at END WHERE id=$2 RETURNING *', [status, req.params.id]);
    if (!s.rowCount) throw Object.assign(new Error('Shipment not found'), { status: 404 });
    await client.query('INSERT INTO shipment_events(shipment_id,status,location,notes) VALUES($1,$2,$3,$4)', [req.params.id,status,location || null,notes || null]);
    await event(client,'shipment',req.params.id,{shipment_id:req.params.id,status,location:location || null},'shipment.status_changed');
    await client.query('COMMIT');
    res.json({ success: true, shipment: s.rows[0] });
  } catch(e) { await client.query('ROLLBACK'); throw e; }
  finally { client.release(); }
}));

router.patch('/admin/products/:id/price', authenticate, requireAdmin, asyncRoute(async (req, res) => {
  const price = Number(req.body.current_price);
  if (!Number.isFinite(price) || price < 0) return res.status(400).json({ success: false, message: 'Valid non-negative current_price required' });
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const p = await client.query('SELECT id,current_price FROM products WHERE id=$1 FOR UPDATE', [req.params.id]);
    if (!p.rowCount) throw Object.assign(new Error('Product not found'), { status: 404 });
    await client.query('UPDATE products SET current_price=$1 WHERE id=$2', [price,p.rows[0].id]);
    await client.query('INSERT INTO price_history(product_id,old_price,new_price,reason,changed_by) VALUES($1,$2,$3,$4,$5)', [p.rows[0].id,p.rows[0].current_price,price,req.body.reason || 'admin_update',req.user.id]);
    await event(client,'product',p.rows[0].id,{product_id:p.rows[0].id,old_price:p.rows[0].current_price,new_price:price},'product.price_changed');
    await client.query('COMMIT');
    res.json({ success: true, product_id:p.rows[0].id,current_price:price });
  } catch(e) { await client.query('ROLLBACK'); throw e; }
  finally { client.release(); }
}));

// Databricks Free Edition uses this HTTPS API; no JDBC or direct RDS access is required.
// Only fixed, allow-listed tables and safe projections are exposed.
const extractors = {
  users: 'SELECT id,full_name,email,role,created_at,updated_at FROM users',
  categories: 'SELECT id,name,description,created_at,updated_at FROM categories',
  products: 'SELECT id,category_id,sku,name,description,base_price,current_price,image_url,is_active,created_at,updated_at FROM products',
  inventory: 'SELECT id,product_id,quantity_available,reorder_level,updated_at FROM inventory',
  carts: 'SELECT id,user_id,status,created_at,updated_at FROM carts',
  cart_items: 'SELECT id,cart_id,product_id,quantity,unit_price,created_at,updated_at FROM cart_items',
  orders: 'SELECT id,user_id,cart_id,status,subtotal,discount_amount,total_amount,currency,created_at,updated_at FROM orders',
  order_items: 'SELECT id,order_id,product_id,product_name,quantity,unit_price,line_total,created_at,updated_at FROM order_items',
  payments: 'SELECT id,order_id,provider,method,status,amount,transaction_reference,created_at,updated_at FROM payments',
  shipments: 'SELECT id,order_id,carrier,tracking_number,status,estimated_delivery_at,delivered_at,created_at,updated_at FROM shipments',
  shipment_events: 'SELECT id,shipment_id,status,location,notes,event_at,created_at,updated_at FROM shipment_events',
  price_history: 'SELECT id,product_id,old_price,new_price,reason,changed_by,created_at,updated_at FROM price_history',
  event_outbox: 'SELECT id,aggregate_type,aggregate_id,event_type,payload,published_at,created_at,updated_at FROM event_outbox'
};
router.get('/etl/:entity', authenticateEtl, asyncRoute(async (req, res) => {
  const base = extractors[req.params.entity];
  if (!base) return res.status(404).json({ success: false, message: 'Unsupported extraction entity' });
  const limit = Math.min(Math.max(parseInt(req.query.limit,10) || 500,1),1000);
  const since = req.query.updated_since || '1970-01-01T00:00:00.000Z';
  if (Number.isNaN(Date.parse(since))) return res.status(400).json({ success:false,message:'updated_since must be an ISO timestamp' });
  let cursor = null;
  if (req.query.cursor) {
    try { cursor = JSON.parse(Buffer.from(String(req.query.cursor),'base64url').toString('utf8')); }
    catch { return res.status(400).json({ success:false,message:'Invalid cursor' }); }
    if (!cursor.updated_at || !cursor.id) return res.status(400).json({ success:false,message:'Invalid cursor payload' });
  }
  const sql = cursor
    ? `${base} WHERE (updated_at,id) > ($1::timestamptz,$2::uuid) ORDER BY updated_at,id LIMIT $3`
    : `${base} WHERE updated_at >= $1::timestamptz ORDER BY updated_at,id LIMIT $2`;
  const params = cursor ? [cursor.updated_at,cursor.id,limit+1] : [since,limit+1];
  const result = await db.query(sql,params);
  const hasMore = result.rows.length > limit;
  const data = result.rows.slice(0,limit);
  const last = data[data.length-1];
  const nextCursor = hasMore && last
    ? Buffer.from(JSON.stringify({updated_at:last.updated_at,id:last.id})).toString('base64url')
    : null;
  res.json({ success:true,entity:req.params.entity,data,record_count:data.length,has_more:hasMore,next_cursor:nextCursor,extracted_at:new Date().toISOString() });
}));

module.exports = router;
