performance.mark('product-js-evaluation-start');

(function () {
  'use strict';

  const PRODUCT_PRICE_CENTS = 24990;
  let cartQuantity = 0;
  let initialized = false;

  function requireElement(id) {
    const element = document.getElementById(id);
    if (!element) throw new Error('Elemento obrigatório ausente: #' + id);
    return element;
  }

  function initializeProduct() {
    if (initialized) return;

    const hero = requireElement('product-hero');
    const quantity = requireElement('quantity');
    const cartCount = requireElement('cart-count');
    const cartStatus = requireElement('cart-status');
    const addButton = requireElement('add-to-cart');
    const colorOptions = Array.from(document.querySelectorAll('.color-option'));
    const thumbnails = Array.from(document.querySelectorAll('.thumbnail'));

    if (colorOptions.length !== 3 || thumbnails.length !== 3) {
      throw new Error('Controles obrigatórios da página estão incompletos.');
    }

    document.getElementById('thumbnails').addEventListener('click', function (event) {
      const button = event.target.closest('.thumbnail');
      if (!button) return;
      hero.src = button.dataset.image;
      hero.alt = button.dataset.alt;
    });

    document.getElementById('color-options').addEventListener('click', function (event) {
      const button = event.target.closest('.color-option');
      if (!button) return;
      colorOptions.forEach(function (option) {
        const selected = option === button;
        option.classList.toggle('selected', selected);
        option.setAttribute('aria-pressed', String(selected));
      });
    });

    addButton.addEventListener('click', function () {
      const selectedQuantity = Number(quantity.value);
      if (!Number.isInteger(selectedQuantity) || selectedQuantity < 1 || selectedQuantity > 5) {
        throw new Error('Quantidade inválida.');
      }
      const selectedColor = colorOptions.find(function (option) {
        return option.getAttribute('aria-pressed') === 'true';
      });
      if (!selectedColor) throw new Error('Cor não selecionada.');

      cartQuantity += selectedQuantity;
      const subtotalCents = selectedQuantity * PRODUCT_PRICE_CENTS;
      const subtotal = (subtotalCents / 100).toLocaleString('pt-BR', {
        style: 'currency',
        currency: 'BRL'
      });
      cartCount.textContent = 'Carrinho: ' + cartQuantity;
      cartStatus.textContent = selectedQuantity + ' unidade(s), cor ' +
        selectedColor.dataset.color + ', adicionada(s). Subtotal: ' + subtotal + '.';
    });

    initialized = true;
    performance.mark('product-js-initialization-complete');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initializeProduct, { once: true });
  } else {
    initializeProduct();
  }
}());

performance.mark('product-js-evaluation-end');
