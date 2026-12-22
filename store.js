/* IP Studio NC — storefront: cart + checkout wiring.
   Prices shown on buttons are display-only; the API re-prices every order
   server-side. Checkout degrades honestly: until Stripe is connected the API
   answers 501 stripe_not_configured and we offer the email order route. */
(function(){
'use strict';
var API = window.IP_API_BASE || 'https://ipstudionc-api.ipstudionc.workers.dev';
var KEY = 'ipnc_cart';
function money(c){ return '$' + (c/100).toFixed(2).replace(/\.00$/, ''); }
function load(){ try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch(e){ return []; } }
function save(cart){ localStorage.setItem(KEY, JSON.stringify(cart)); badge(cart); }
function badge(cart){ cart = cart || load(); var n = cart.reduce(function(s,i){ return s + i.qty; }, 0);
  document.querySelectorAll('[data-cart-count]').forEach(function(el){ el.textContent = n ? ' (' + n + ')' : ''; }); }
function toast(html){
  var t = document.getElementById('ip-toast');
  if (!t){ t = document.createElement('div'); t.id = 'ip-toast';
    t.style.cssText = 'position:fixed;left:50%;bottom:22px;transform:translateX(-50%);background:#12141f;border:1px solid #23263a;color:#eef0f8;padding:12px 18px;border-radius:10px;z-index:99;font-size:14px;box-shadow:0 14px 30px rgba(0,0,0,.5)';
    document.body.appendChild(t); }
  t.innerHTML = html; t.style.display = 'block';
  clearTimeout(t._h); t._h = setTimeout(function(){ t.style.display = 'none'; }, 4200);
}
function addToCart(sku, name, price, qty){
  var cart = load(), found = null;
  cart.forEach(function(i){ if (i.sku === sku) found = i; });
  if (found) found.qty += (qty || 1); else cart.push({sku:sku, name:name, price_cents:price, qty:(qty || 1)});
  save(cart);
  toast('Added to cart: ' + name + ' — <a href="/cart.html" style="color:#2f7bff;font-weight:700">View cart &amp; check out</a>');
}
async function post(path, body){
  var r = await fetch(API + path, {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body)});
  var d = {}; try { d = await r.json(); } catch(e){}
  return {status: r.status, data: d};
}
function notConfiguredMsg(d){
  return (d && d.detail) || 'Online checkout is not open yet — no charge was made. Order by email: ipstudionc@gmail.com';
}
function mailtoOrder(cart, email){
  var lines = cart.map(function(i){ return i.qty + ' x ' + i.name + ' — ' + money(i.price_cents * i.qty); });
  var total = cart.reduce(function(s,i){ return s + i.price_cents * i.qty; }, 0);
  var body = lines.join('\n') + '\nTotal: ' + money(total) + (email ? '\nDelivery email: ' + email : '');
  return 'mailto:ipstudionc@gmail.com?subject=' + encodeURIComponent('Order — IP Studio NC') + '&body=' + encodeURIComponent(body);
}
async function checkout(cart, email, msgEl){
  function say(t){ if (msgEl) msgEl.innerHTML = t; else toast(t); }
  if (!cart.length){ say('Your cart is empty.'); return; }
  if (!email || email.indexOf('@') < 0){ say('Enter the email for delivery first.'); return; }
  say('Opening secure checkout…');
  var out;
  try { out = await post('/api/checkout', {items: cart.map(function(i){ return {sku:i.sku, qty:i.qty}; }), email: email}); }
  catch(e){ say('Could not reach checkout. <a href="' + mailtoOrder(cart, email) + '">Order by email instead</a>.'); return; }
  var d = out.data;
  if (d.url){ localStorage.removeItem(KEY); location.href = d.url; return; }
  if (d.free){
    localStorage.removeItem(KEY);
    var links = (d.downloads || []).map(function(x){ return '<a href="' + x.url + '">' + x.item + '</a>'; }).join('<br>');
    say('Done — your free order is confirmed.' + (links ? '<br>' + links : '<br>Delivery details were sent to ' + email + '.'));
    renderCart(); return;
  }
  if (d.error === 'stripe_not_configured' || out.status === 501){
    say(notConfiguredMsg(d) + '<br><a href="' + mailtoOrder(cart, email) + '">Send this order by email</a> — same prices, delivery by hand.');
    return;
  }
  say((d.detail || d.error || 'Checkout failed.') + ' <a href="' + mailtoOrder(cart, email) + '">Order by email</a>.');
}
async function subscribe(tier, btn){
  var email = prompt('Email for your membership billing and studio access:');
  if (!email) return;
  var sku = 'member-' + tier;
  var out;
  try { out = await post('/api/checkout', {items:[{sku:sku, qty:1}], email: email}); }
  catch(e){ toast('Could not reach checkout. Email ipstudionc@gmail.com to join.'); return; }
  var d = out.data;
  if (d.url){ location.href = d.url; return; }
  if (d.error === 'stripe_not_configured' || out.status === 501){
    toast(notConfiguredMsg(d) + '<br><a href="mailto:ipstudionc@gmail.com?subject=' + encodeURIComponent('Membership — ' + tier) + '">Join by email</a>.');
    return;
  }
  toast(d.detail || d.error || 'Membership checkout failed.');
}
function renderCart(){
  var box = document.getElementById('cart-items'); if (!box) return;
  var cart = load();
  if (!cart.length){ box.innerHTML = '<p class="sub">Your cart is empty.</p>'; }
  else {
    box.innerHTML = cart.map(function(i, idx){
      return '<div class="card" style="display:flex;gap:14px;align-items:center;justify-content:space-between;margin-bottom:10px">' +
        '<div><b>' + i.name + '</b><br><span style="color:#9aa0b8">' + money(i.price_cents) + ' each</span></div>' +
        '<div>Qty <button class="btn ghost" data-dec="' + idx + '">−</button> ' + i.qty +
        ' <button class="btn ghost" data-inc="' + idx + '">+</button>' +
        ' <b style="margin-left:12px">' + money(i.price_cents * i.qty) + '</b>' +
        ' <button class="btn ghost" data-del="' + idx + '">Remove</button></div></div>';
    }).join('');
  }
  var total = cart.reduce(function(s,i){ return s + i.price_cents * i.qty; }, 0);
  var t = document.getElementById('cart-total'); if (t) t.textContent = money(total);
  box.querySelectorAll('[data-inc]').forEach(function(b){ b.onclick = function(){ var c = load(); c[+b.dataset.inc].qty++; save(c); renderCart(); }; });
  box.querySelectorAll('[data-dec]').forEach(function(b){ b.onclick = function(){ var c = load(); var i = +b.dataset.dec; c[i].qty--; if (c[i].qty < 1) c.splice(i,1); save(c); renderCart(); }; });
  box.querySelectorAll('[data-del]').forEach(function(b){ b.onclick = function(){ var c = load(); c.splice(+b.dataset.del, 1); save(c); renderCart(); }; });
}
document.addEventListener('DOMContentLoaded', function(){
  badge();
  document.querySelectorAll('[data-buy]').forEach(function(b){
    b.addEventListener('click', function(){
      addToCart(b.getAttribute('data-buy'), b.getAttribute('data-name'), Number(b.getAttribute('data-price') || 0), 1);
      if (b.hasAttribute('data-buynow')) location.href = '/cart.html';
    });
  });
  document.querySelectorAll('[data-subscribe]').forEach(function(b){
    b.addEventListener('click', function(){ subscribe(b.getAttribute('data-subscribe'), b); });
  });
  renderCart();
  var co = document.getElementById('checkout-btn');
  if (co) co.addEventListener('click', function(){
    checkout(load(), (document.getElementById('cart-email') || {}).value || '', document.getElementById('checkout-msg'));
  });
  // Booking form: online 50% deposit when Stripe is on, email fallback until then.
  var form = document.getElementById('book');
  if (form) form.addEventListener('submit', async function(e){
    e.preventDefault();
    var v = function(id){ var el = document.getElementById(id); return el ? el.value || '' : ''; };
    var msg = document.getElementById('book-msg');
    var payload = {name: v('f-name'), email: v('f-email'), service: v('f-service'), date: v('f-date'), time: v('f-time'), notes: v('f-notes')};
    if (msg) msg.textContent = 'Checking online booking…';
    var out = null;
    try { out = await post('/api/bookings', payload); } catch(err){}
    if (out && out.data && out.data.url){ location.href = out.data.url; return; }
    if (msg) msg.textContent = 'Online deposit payment is not open yet — sending your booking by email instead.';
    var body = 'Name: ' + payload.name + '\nEmail: ' + payload.email + '\nService: ' + payload.service + '\nDate: ' + payload.date + '\nTime: ' + payload.time + '\n\n' + payload.notes;
    location.href = 'mailto:ipstudionc@gmail.com?subject=' + encodeURIComponent('Booking — ' + payload.service) + '&body=' + encodeURIComponent(body);
  });
  // Checkout status page: ?ok=1&session_id=… -> show paid downloads.
  var dl = document.getElementById('download-list');
  if (dl){
    var q = new URLSearchParams(location.search);
    if (q.get('ok') === '1' && q.get('session_id')){
      dl.innerHTML = 'Confirming payment…';
      var tries = 0;
      (function poll(){
        fetch(API + '/api/downloads?session_id=' + encodeURIComponent(q.get('session_id')))
          .then(function(r){ return r.json(); }).then(function(d){
            if (d.status === 'paid'){
              dl.innerHTML = d.downloads && d.downloads.length
                ? d.downloads.map(function(x){ return '<p><a class="btn" href="' + x.url + '">Download — ' + x.file + '</a> <span style="color:#9aa0b8">link expires ' + x.expires_at + '</span></p>'; }).join('')
                : '<p class="sub">Payment confirmed. Services and bookings are confirmed by email; download items are also emailed.</p>';
            } else if (++tries < 6){ dl.innerHTML = 'Confirming payment…'; setTimeout(poll, 2500); }
            else dl.innerHTML = '<p class="sub">Payment is processing — your download links will arrive by email.</p>';
          }).catch(function(){ dl.innerHTML = '<p class="sub">Payment received — your download links will arrive by email.</p>'; });
      })();
    }
  }
});
window.IPStore = {add: addToCart, checkout: checkout, subscribe: subscribe, renderCart: renderCart, API: API};
})();
