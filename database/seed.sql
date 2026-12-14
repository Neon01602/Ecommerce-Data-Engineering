INSERT INTO categories(name,description) VALUES
('Electronics','Phones, laptops and accessories'),
('Home','Home and kitchen essentials'),
('Fashion','Clothing and accessories')
ON CONFLICT(name) DO NOTHING;

INSERT INTO products(category_id,sku,name,description,base_price,current_price,image_url)
SELECT c.id,v.sku,v.name,v.description,v.price,v.price,NULL
FROM (VALUES
 ('Electronics','ELEC-PHN-001','Demo Smartphone','Sample smartphone for checkout and pricing tests',24999.00),
 ('Electronics','ELEC-LAP-001','Demo Laptop','Sample laptop for cart conversion analysis',64999.00),
 ('Home','HOME-MUG-001','Ceramic Coffee Mug','Sample home product',399.00),
 ('Fashion','FASH-BAG-001','Everyday Backpack','Sample fashion accessory',1499.00)
) AS v(category,sku,name,description,price)
JOIN categories c ON c.name=v.category
ON CONFLICT(sku) DO NOTHING;

INSERT INTO inventory(product_id,quantity_available,reorder_level)
SELECT id,25,5 FROM products
ON CONFLICT(product_id) DO NOTHING;
