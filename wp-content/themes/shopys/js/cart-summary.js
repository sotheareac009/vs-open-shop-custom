/**
 * Cart Summary — AJAX remove + auto-refresh on add-to-cart
 * Supports special_condition mode: renders from localStorage instead of WooCommerce.
 */
(function () {
    'use strict';

    /* ── Helpers ─────────────────────────────────────────────────── */

    function getAtts(wrapper) {
        return {
            show_checkout: wrapper.dataset.showCheckout || 'true',
            show_print: wrapper.dataset.showPrint || 'true',
            title: wrapper.dataset.title || '',
        };
    }

    /** Fade old widget out, insert new HTML, fade in */
    function replaceWidget(wrapper, newHtml) {
        var tmp = document.createElement('div');
        tmp.innerHTML = newHtml;
        var newWidget = tmp.firstElementChild;
        if (!newWidget) return;

        wrapper.style.transition = 'opacity 0.2s';
        wrapper.style.opacity = '0';

        setTimeout(function () {
            if (wrapper.parentNode) {
                wrapper.parentNode.insertBefore(newWidget, wrapper);
                wrapper.parentNode.removeChild(wrapper);
            }
            newWidget.style.opacity = '0';
            newWidget.style.transition = 'opacity 0.2s';
            requestAnimationFrame(function () {
                newWidget.style.opacity = '1';
            });
        }, 220);
    }

    /** Build FormData for a WP AJAX action */
    function buildForm(action, extras) {
        var fd = new FormData();
        fd.append('action', action);
        fd.append('nonce', shopysCsParams.nonce);
        Object.keys(extras).forEach(function (k) { fd.append(k, extras[k]); });
        return fd;
    }

    /** Refresh every .shopys-cs widget on the page */
    function refreshAll() {
        document.querySelectorAll('.shopys-cs').forEach(function (wrapper) {
            var isSpecial = (wrapper.getAttribute('data-special-condition') || '').trim().toLowerCase() === 'true';
            if (isSpecial) {
                renderSpecialCart(wrapper);
            } else {
                var atts = getAtts(wrapper);
                fetch(shopysCsParams.ajaxUrl, {
                    method: 'POST',
                    body: buildForm('shopys_refresh_cart_summary', atts),
                    credentials: 'same-origin',
                })
                    .then(function (r) { return r.json(); })
                    .then(function (data) {
                        if (data.success) {
                            replaceWidget(wrapper, data.data.html);
                            updateHeaderCount(data.data.count);
                        }
                    })
                    .catch(function (err) { console.warn('Cart refresh error:', err); });
            }
        });
    }

    /** Update WC mini-cart count badges in the theme header */
    function updateHeaderCount(count) {
        if (typeof count === 'undefined') return;
        document.querySelectorAll('.cart-contents-count, .wc-block-mini-cart__badge').forEach(function (el) {
            el.textContent = count;
        });
    }

    /* ── Special Condition: sync WC cart → localStorage → render ── */

    /**
     * Fetches live WC cart items, merges them into localStorage,
     * then re-renders every special cart widget on the page.
     * Exposed as window.shopysSyncWcCart for use by product-grid.js.
     */
    function syncWcAndRender() {
        var specialWrappers = Array.from(document.querySelectorAll('.shopys-cs')).filter(function (w) {
            return (w.getAttribute('data-special-condition') || '').trim().toLowerCase() === 'true';
        });
        if (!specialWrappers.length) return;

        var fd = new FormData();
        fd.append('action', 'shopys_get_wc_cart_items');
        fd.append('nonce', shopysCsParams.nonce);

        fetch(shopysCsParams.ajaxUrl, {
            method: 'POST',
            body: fd,
            credentials: 'same-origin',
        })
            .then(function (r) { return r.json(); })
            .then(function (data) {
                if (data.success && Array.isArray(data.data) && data.data.length > 0) {
                    var stored = localStorage.getItem('special_cart_items');
                    var localItems = [];
                    if (stored) { try { localItems = JSON.parse(stored); } catch (e) { localItems = []; } }
                    if (!Array.isArray(localItems)) localItems = [];

                    var wcIds = data.data.map(function (i) { return String(i.id); });
                    var localOnly = localItems.filter(function (i) {
                        return wcIds.indexOf(String(i.id)) === -1;
                    });

                    var merged = data.data.concat(localOnly);
                    localStorage.setItem('special_cart_items', JSON.stringify(merged));
                }
                // If WC cart empty, leave localStorage as-is (local-only items survive)
                specialWrappers.forEach(function (w) { renderSpecialCart(w); });
            })
            .catch(function (err) {
                console.warn('Special cart sync error:', err);
                specialWrappers.forEach(function (w) { renderSpecialCart(w); });
            });
    }

    // Expose so product-grid.js can call it after saving to localStorage
    window.shopysSyncWcCart = syncWcAndRender;

    /* ── Special Condition: render from localStorage ─────────────── */

    /**
     * Reads `special_cart_items` from localStorage and populates
     * the .shopys-cs__special-items container + updates the grand total.
     */
    function renderSpecialCart(wrapper) {
        var itemsContainer = wrapper.querySelector('.shopys-cs__special-items');
        var emptyEl = wrapper.querySelector('.shopys-cs__empty--special');
        var tableWrap = wrapper.querySelector('.shopys-cs__table-wrap');
        var totalVal = wrapper.querySelector('.shopys-cs__special-total-val');

        if (!itemsContainer) return;

        // Read items from localStorage
        var stored = localStorage.getItem('special_cart_items');
        var items = [];
        if (stored) {
            try { items = JSON.parse(stored); } catch (e) { items = []; }
        }
        if (!Array.isArray(items)) items = [];

        // Toggle empty state vs table
        if (emptyEl) emptyEl.style.display = items.length ? 'none' : '';
        if (tableWrap) tableWrap.style.display = items.length ? '' : 'none';

        // Build row HTML
        var html = '';
        var grandTotal = 0;

        items.forEach(function (item) {
            // price may contain HTML (e.g. <span class="woocommerce-Price-amount">)
            var priceRaw = parseFloat((item.price || '0').toString().replace(/[^0-9.]/g, '')) || 0;
            var qty = parseInt(item.quantity, 10) || 1;
            var lineTotal = priceRaw * qty;
            grandTotal += lineTotal;

            var imgHtml = item.image
                ? '<img class="shopys-cs__thumb" src="' + escAttr(item.image) + '" alt="' + escAttr(item.name) + '" loading="lazy"/>'
                : '<div class="shopys-cs__thumb shopys-cs__thumb--placeholder"></div>';

            var skuHtml = item.sku
                ? '<span class="shopys-cs__sku">SKU: ' + escHtml(item.sku) + '</span>'
                : '';

            var priceDisplay = item.price ? stripTags(item.price) : '\u2014';
            var lineTotalDisplay = lineTotal > 0 ? formatPrice(lineTotal) : priceDisplay;

            html += '<div class="shopys-cs__row shopys-cs__row--item" data-special-id="' + escAttr(item.id) + '">'
                + '<div class="shopys-cs__col-product">'
                + '<div class="shopys-cs__thumb-link">' + imgHtml + '</div>'
                + '<div class="shopys-cs__meta">'
                + '<span class="shopys-cs__name">' + escHtml(item.name || '\u2014') + '</span>'
                + skuHtml
                + '</div>'
                + '</div>'
                + '<div class="shopys-cs__col-price">' + priceDisplay + '</div>'
                + '<div class="shopys-cs__col-qty"><span class="shopys-cs__qty-badge">' + qty + '</span></div>'
                + '<div class="shopys-cs__col-total">' + lineTotalDisplay + '</div>'
                + '<div class="shopys-cs__col-remove">'
                + '<button class="shopys-cs__remove-btn shopys-cs__remove-btn--special"'
                + ' data-special-id="' + escAttr(item.id) + '"'
                + ' title="Remove item" aria-label="Remove item">'
                + '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">'
                + '<polyline points="3 6 5 6 21 6"/>'
                + '<path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>'
                + '<path d="M10 11v6M14 11v6"/>'
                + '<path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>'
                + '</svg>'
                + '</button>'
                + '</div>'
                + '</div>';
        });

        itemsContainer.innerHTML = html;

        // Update grand total
        if (totalVal) {
            totalVal.textContent = items.length ? formatPrice(grandTotal) : '\u2014';
        }
    }

    /* ── Tiny helpers ────────────────────────────────────────────── */

    function escHtml(str) {
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }
    function escAttr(str) { return escHtml(str); }

    function stripTags(str) {
        var tmp = document.createElement('div');
        tmp.innerHTML = str;
        return tmp.textContent || tmp.innerText || '';
    }

    function formatPrice(num) {
        return num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    /* ── Init: sync WC cart → localStorage, then render ─────────── */

    document.addEventListener('DOMContentLoaded', function () {
        var hasSpecial = document.querySelector('.shopys-cs[data-special-condition="true"]');
        if (!hasSpecial) return;

        // Show loading placeholder while fetching
        document.querySelectorAll('.shopys-cs[data-special-condition="true"]').forEach(function (w) {
            var c = w.querySelector('.shopys-cs__special-items');
            if (c) c.innerHTML = '<div style="padding:12px;opacity:0.5;font-size:13px;">Loading…</div>';
        });

        syncWcAndRender();
    });

    /* ── Listen: Special remove button ──────────────────────────── */
    document.addEventListener('click', function (e) {
        var btn = e.target.closest('.shopys-cs__remove-btn--special');
        if (!btn) return;
        e.preventDefault();

        var productId = btn.getAttribute('data-special-id') || '';
        if (!productId) return;

        // Dim row visually
        var row = btn.closest('.shopys-cs__row--item');
        if (row) {
            row.style.transition = 'opacity 0.15s';
            row.style.opacity = '0.3';
            row.style.pointerEvents = 'none';
        }
        btn.disabled = true;

        // ── Remove from WC cart server-side first (source of truth) ──
        var fd = new FormData();
        fd.append('action', 'shopys_special_remove_from_cart');
        fd.append('nonce', shopysCsParams.nonce);
        fd.append('product_id', productId);

        fetch(shopysCsParams.ajaxUrl, {
            method: 'POST',
            body: fd,
            credentials: 'same-origin',
        })
            .then(function (r) { return r.json(); })
            .then(function () {
                // After WC removal, sync localStorage from WC and re-render
                syncWcAndRender();
            })
            .catch(function (err) {
                console.warn('Special remove error:', err);
                // Fallback: remove from localStorage only and re-render
                var stored = localStorage.getItem('special_cart_items');
                var items = [];
                if (stored) { try { items = JSON.parse(stored); } catch (ex) { items = []; } }
                items = items.filter(function (i) { return String(i.id) !== String(productId); });
                localStorage.setItem('special_cart_items', JSON.stringify(items));
                syncWcAndRender();
            });
    });

    /* ── Listen: WooCommerce added_to_cart ───────────────────────── */
    function bindAddedToCart() {
        jQuery(document.body).on('added_to_cart', function () {
            // For special widgets: re-sync from WC; for normal widgets: standard refresh
            var hasSpecial = !!document.querySelector('.shopys-cs[data-special-condition="true"]');
            if (hasSpecial) {
                syncWcAndRender();
            }
            // Also refresh any non-special cart summaries on the same page
            document.querySelectorAll('.shopys-cs').forEach(function (wrapper) {
                var isSpecial = (wrapper.getAttribute('data-special-condition') || '').trim().toLowerCase() === 'true';
                if (!isSpecial) {
                    var atts = getAtts(wrapper);
                    fetch(shopysCsParams.ajaxUrl, {
                        method: 'POST',
                        body: buildForm('shopys_refresh_cart_summary', atts),
                        credentials: 'same-origin',
                    })
                        .then(function (r) { return r.json(); })
                        .then(function (data) {
                            if (data.success) {
                                replaceWidget(wrapper, data.data.html);
                                updateHeaderCount(data.data.count);
                            }
                        })
                        .catch(function (err) { console.warn('Cart refresh error:', err); });
                }
            });
        });
    }

    if (typeof jQuery !== 'undefined') {
        bindAddedToCart();
    } else {
        var _jqWait = setInterval(function () {
            if (typeof jQuery !== 'undefined') {
                clearInterval(_jqWait);
                bindAddedToCart();
            }
        }, 300);
    }

    /* ── Listen: Normal WC remove button ────────────────────────── */
    document.addEventListener('click', function (e) {
        var btn = e.target.closest('.shopys-cs__remove-btn');
        if (!btn) return;
        if (btn.classList.contains('shopys-cs__remove-btn--special')) return; // handled above
        e.preventDefault();

        var wrapper = btn.closest('.shopys-cs');
        var cartKey = btn.dataset.cartKey;
        var atts = getAtts(wrapper);
        if (!cartKey) return;

        var row = btn.closest('.shopys-cs__row--item');
        if (row) {
            row.style.transition = 'opacity 0.15s';
            row.style.opacity = '0.3';
            row.style.pointerEvents = 'none';
        }
        btn.disabled = true;

        fetch(shopysCsParams.ajaxUrl, {
            method: 'POST',
            body: buildForm('shopys_remove_cart_item', Object.assign({ cart_item_key: cartKey }, atts)),
            credentials: 'same-origin',
        })
            .then(function (r) { return r.json(); })
            .then(function (data) {
                if (data.success) {
                    replaceWidget(wrapper, data.data.html);
                    updateHeaderCount(data.data.count);
                } else {
                    if (row) { row.style.opacity = '1'; row.style.pointerEvents = ''; }
                    btn.disabled = false;
                    console.warn('Cart remove failed:', data.data);
                }
            })
            .catch(function (err) {
                console.error('Cart remove error:', err);
                if (row) { row.style.opacity = '1'; row.style.pointerEvents = ''; }
                btn.disabled = false;
            });
    });

    /* ── Listen: storage event (sync across tabs) ────────────────── */
    window.addEventListener('storage', function (e) {
        if (e.key !== 'special_cart_items') return;
        syncWcAndRender();
    });

})();
