var test = require('node:test');
var assert = require('node:assert/strict');

var invoice = require('../lib/invoice');
var orders = require('../lib/orders');
var pricing = require('../lib/pricing');

function makeInMemoryOrder(items, coupon) {
  var totals = pricing.computeTotals(items, coupon || '');
  var db = {
    nextOrderId: 1,
    orders: []
  };

  return orders.add(db, {
    date: '2026-01-01',
    items: items,
    coupon: coupon || '',
    subtotal: totals.subtotal,
    discount: totals.discount,
    tax: totals.tax,
    total: totals.total
  });
}

test('invoice total and GST match the order pricing for the billed HSN slab', function () {
  var order = makeInMemoryOrder([
    { id: 1, name: 'Rice', hsn: '1006', price: 100, qty: 1 }
  ]);
  var figures = invoice.computeInvoiceFigures(order);

  assert.equal(order.tax, 5);
  assert.equal(order.total, 105);
  assert.equal(figures.tax, order.tax);
  assert.equal(figures.cgst, 2.5);
  assert.equal(figures.sgst, 2.5);
  assert.equal(figures.total, order.total);
  assert.equal(figures.rows[0].gstPercent, 5);
  assert.equal(figures.rows[0].lineTax, 5);
});

test('invoice uses the same decimal gstRate interpretation as order pricing', function () {
  var order = {
    items: [{ name: 'Item', price: 100, qty: 1, gstRate: 0.05 }]
  };

  assert.equal(pricing.computeTotals(order.items, '').tax, 5);
  assert.equal(invoice.computeInvoiceFigures(order).tax, 5);
});

test('invoice applies flat coupon discount before GST, matching the billed order', function () {
  var order = makeInMemoryOrder([
    { id: 1, name: 'Item', hsn: '0902', gstRate: 18, price: 300, qty: 1 }
  ], 'FLAT50');
  var figures = invoice.computeInvoiceFigures(order);

  assert.equal(order.discount, 50);
  assert.equal(order.tax, 45);
  assert.equal(order.total, 295);
  assert.equal(figures.discount, order.discount);
  assert.equal(figures.tax, order.tax);
  assert.equal(figures.rows[0].lineTax, 45);
  assert.equal(figures.total, order.total);
});

test('invoice applies the capped percentage coupon to subtotal and matches the billed order', function () {
  var order = makeInMemoryOrder([
    { id: 1, name: 'Item', hsn: '1006', gstRate: 5, price: 2000, qty: 1 }
  ], 'SAVE10');
  var figures = invoice.computeInvoiceFigures(order);

  assert.equal(order.discount, 150);
  assert.equal(order.tax, 92.5);
  assert.equal(order.total, 1942.5);
  assert.equal(figures.discount, order.discount);
  assert.equal(figures.tax, order.tax);
  assert.equal(figures.rows[0].lineTax, 92.5);
  assert.equal(figures.total, order.total);
});

test('invoice reports combined GST and does not flag a matching order total', function () {
  var order = makeInMemoryOrder([
    { id: 1, name: 'Rice', hsn: '1006', price: 100, qty: 1 }
  ]);
  var html = invoice.render(order);

  assert.match(html, /CGST \+ SGST \(Total GST\)/);
  assert.doesNotMatch(html, /<td>CGST<\/td>|<td>SGST<\/td>/);
  assert.doesNotMatch(html, /Accountant Reconciliation Notice/);
  assert.match(html, /CGST \+ SGST \(Total GST\)<\/td><td class="r">₹5\.00/);
  assert.match(html, /Invoice Total<\/td><td class="r">₹105\.00/);
});
