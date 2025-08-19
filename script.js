// ✅ Wait for rrweb and SessionRecorder before starting
waitForRecorder();

function waitForRecorder() {
    const maxTime = 6000;
    const interval = 20;
    const start = Date.now();

    function poll() {
        if (typeof rrweb !== 'undefined' &&
            typeof SessionRecorder !== 'undefined' &&
            typeof SessionRecorder.start === 'function') {
            console.log('[Recorder] Ready after', Date.now() - start, 'ms');
            SessionRecorder.start();
            return;
        }

        if (Date.now() - start < maxTime) {
            setTimeout(poll, interval);
        } else {
            console.warn('[Recorder] Load timeout. Check script order.');
        }
    }

    poll();
}

document.addEventListener('DOMContentLoaded', () => {
    window.allProducts = [];
    window.currentPage = 1;
    window.productsPerPage = 8;

    setupDropdownNav();
    setupSearch();
    setupCartModal();
    updateCartIcon();

    if (document.querySelector('#home')) {
        setupProfileForm();
        setupUtilities();
    }
    if (document.querySelector('#products')) {
        loadWatches();
        setupPagination();
    }
    if (document.querySelector('#straps-section')) {
        loadStraps();
    }
});

/* ---------- NAV ---------- */
function setupDropdownNav() {
    const container = document.getElementById('products-dropdown-container');
    const menu = document.getElementById('products-dropdown-menu');
    if (!container) return;
    container.addEventListener('mouseenter', () => menu.classList.remove('hidden'));
    container.addEventListener('mouseleave', () => menu.classList.add('hidden'));
}

function setupSearch() {
    const searchButton = document.getElementById('search-button');
    const searchBar = document.getElementById('search-bar');
    if (!searchButton) return;
    const performRedirect = () => {
        const query = searchBar.value.trim();
        if (query) {
            const targetPage = window.location.pathname.includes('straps') ? '/straps' : '/products';
            window.location.href = `${targetPage}?search=${encodeURIComponent(query)}`;
        }
    };
    searchButton.addEventListener('click', performRedirect);
    searchBar.addEventListener('keyup', (e) => e.key === 'Enter' && performRedirect());
}

/* ---------- WATCHES ---------- */
async function loadWatches() {
    const productGrid = document.getElementById('product-grid');
    if (!productGrid) return;
    if (productGrid.children.length > 0 && !productGrid.innerHTML.includes('Loading')) {
        console.log('[Watches] Already rendered. Skipping fetch.');
        return;
    }
    document.getElementById('loading-products').style.display = 'block';

    try {
        const response = await fetch('/api/watches');
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        window.allProducts = await response.json();

        const urlParams = new URLSearchParams(window.location.search);
        const searchQuery = urlParams.get('search');
        if (searchQuery) {
            document.getElementById('search-bar').value = searchQuery;
            performLocalSearch(searchQuery, window.allProducts, displayWatchesPage);
        } else {
            displayWatchesPage(window.currentPage);
        }
    } catch (error) {
        console.error('Failed to load watches:', error);
        if (productGrid.children.length === 0) {
            productGrid.innerHTML = '<p class="text-center col-span-full text-gray-600">Products loaded during session.</p>';
        }
    } finally {
        document.getElementById('loading-products').style.display = 'none';
    }
}

function displayWatchesPage(page, productList = window.allProducts) {
    const productGrid = document.getElementById('product-grid');
    if (!productGrid) return;

    const startIndex = (page - 1) * window.productsPerPage;
    const endIndex = startIndex + window.productsPerPage;
    const paginatedProducts = productList.slice(startIndex, endIndex);

    const fragment = document.createDocumentFragment();
    paginatedProducts.forEach(product => fragment.appendChild(createWatchCard(product)));

    productGrid.innerHTML = '';
    productGrid.appendChild(fragment);
    updatePaginationControls(productList.length);

    // ensure replay sees the populated grid
    setTimeout(() => rrweb.record?.takeFullSnapshot?.(), 200);
}

function createWatchCard(watch) {
    const card = document.createElement('div');
    card.className = 'product-card bg-white rounded-lg shadow-lg overflow-hidden flex flex-col';
    card.innerHTML = `
        <div class="flex-grow" data-product-id="${watch.id}">
            <img src="${watch.imageUrl}" alt="${watch.name}" class="w-full h-48 object-cover pointer-events-none">
            <div class="p-6 pointer-events-none">
                <h3 class="text-xl font-semibold mb-2">${watch.name}</h3>
                <p class="text-2xl font-bold text-blue-600 mb-2">$${watch.price.toLocaleString()}</p>
                <p class="text-gray-600">${watch.description}</p>
            </div>
        </div>
        <div class="p-4 border-t">
            <button class="add-to-cart-btn w-full bg-green-500 text-white px-4 py-2 rounded-md hover:bg-green-600 transition" data-product-id="${watch.id}">Add to Cart</button>
        </div>
    `;
    card.querySelector('[data-product-id]').addEventListener('click', () => showWatchDetail(watch.id));
    card.querySelector('.add-to-cart-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        addToCart(watch.id);
    });
    return card;
}

/* ---------- STRAPS ---------- */
async function loadStraps() {
    const strapsGrid = document.getElementById('straps-grid');
    if (!strapsGrid) return;
    if (strapsGrid.children.length > 0 && !strapsGrid.innerHTML.includes('Loading')) {
        console.log('[Straps] Already rendered. Skipping fetch.');
        return;
    }
    document.getElementById('loading-straps').style.display = 'block';

    try {
        const response = await fetch('/api/straps');
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        const straps = await response.json();
        strapsGrid.innerHTML = '';
        straps.forEach(strap => strapsGrid.appendChild(createStrapCard(strap)));
    } catch (error) {
        console.error('Failed to load straps:', error);
        if (strapsGrid.children.length === 0) {
            strapsGrid.innerHTML = '<p class="text-center col-span-full text-gray-600">Straps loaded during session.</p>';
        }
    } finally {
        document.getElementById('loading-straps').style.display = 'none';
    }

    setTimeout(() => rrweb.record?.takeFullSnapshot?.(), 200);
}

function createStrapCard(strap) {
    const card = document.createElement('div');
    card.className = 'product-card bg-white rounded-lg shadow-lg overflow-hidden flex flex-col';
    card.innerHTML = `
        <div class="flex-grow">
            <img src="${strap.imageUrl}" alt="${strap.name}" class="w-full h-48 object-cover">
            <div class="p-6">
                <h3 class="text-xl font-semibold mb-2">${strap.name}</h3>
                <p class="text-2xl font-bold text-blue-600 mb-2">$${strap.price.toLocaleString()}</p>
                <p class="text-gray-600">Material: ${strap.material}</p>
            </div>
        </div>
        <div class="p-4 border-t">
            <button class="add-to-cart-btn w-full bg-green-500 text-white px-4 py-2 rounded-md hover:bg-green-600 transition" data-product-id="${strap.id}">Add to Cart</button>
        </div>
    `;
    card.querySelector('.add-to-cart-btn').addEventListener('click', () => addToCart(strap.id));
    return card;
}

/* ---------- CART ---------- */
async function addToCart(productId) {
    try {
        const response = await fetch('/api/cart', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ productId, quantity: 1 })
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Failed to add to cart');
        showToast(result.message);
        updateCartIcon();
    } catch (error) {
        console.error('Add to cart failed:', error);
        showToast('Error: Could not add to cart.', true);
    }
}

function showToast(message, isError = false) {
    const toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.className = `fixed bottom-5 right-5 text-white px-6 py-3 rounded-lg shadow-lg transition-opacity duration-300 ${isError ? 'bg-red-500' : 'bg-green-500'}`;
    toast.classList.remove('opacity-0');
    setTimeout(() => toast.classList.add('opacity-0'), 3000);
}

async function updateCartIcon() {
    const cartCountEl = document.getElementById('cart-count');
    try {
        const response = await fetch('/api/cart');
        const cart = await response.json();
        const totalItems = cart.reduce((sum, item) => sum + item.quantity, 0);
        cartCountEl.textContent = totalItems;
        cartCountEl.classList.toggle('hidden', totalItems === 0);
    } catch (error) {
        console.error('Failed to update cart icon:', error);
    }
}

function setupCartModal() {
    const cartButton = document.getElementById('cart-button');
    const cartModal = document.getElementById('cart-modal');
    const closeButton = document.getElementById('close-cart-modal');
    const clearButton = document.getElementById('clear-cart-button');

    cartButton.addEventListener('click', async () => {
        cartModal.classList.add('flex');
        const cartItemsContainer = document.getElementById('cart-items');
        const cartTotalEl = document.getElementById('cart-total');
        cartItemsContainer.innerHTML = '<p>Loading cart...</p>';

        try {
            const response = await fetch('/api/cart');
            const cart = await response.json();
            if (cart.length === 0) {
                cartItemsContainer.innerHTML = '<p class="text-gray-500">Your cart is empty.</p>';
                cartTotalEl.textContent = '$0.00';
                return;
            }

            cartItemsContainer.innerHTML = '';
            let total = 0;
            cart.forEach(item => {
                const itemEl = document.createElement('div');
                itemEl.className = 'flex justify-between items-center py-2 border-b';
                itemEl.innerHTML = `
                    <div>
                        <p class="font-semibold">${item.name}</p>
                        <p class="text-sm text-gray-500">Quantity: ${item.quantity}</p>
                    </div>
                    <p class="font-semibold">$${(item.price * item.quantity).toLocaleString()}</p>
                `;
                cartItemsContainer.appendChild(itemEl);
                total += item.price * item.quantity;
            });
            cartTotalEl.textContent = `$${total.toLocaleString()}`;
        } catch (error) {
            cartItemsContainer.innerHTML = '<p class="text-red-500">Could not load cart.</p>';
        }
    });

    closeButton.addEventListener('click', () => cartModal.classList.remove('flex'));
    clearButton.addEventListener('click', async () => {
        try {
            await fetch('/api/cart', { method: 'DELETE' });
            showToast('Cart cleared!');
            updateCartIcon();
            cartModal.classList.remove('flex');
        } catch (error) {
            showToast('Error: Could not clear cart.', true);
        }
    });
}

/* ---------- UTIL ---------- */
function performLocalSearch(query, itemList, displayFunction) {
    const filtered = itemList.filter(item =>
        item.name.toLowerCase().includes(query.toLowerCase()) ||
        item.description.toLowerCase().includes(query.toLowerCase())
    );
    displayFunction(1, filtered);
    document.getElementById('pagination-controls').style.display =
        filtered.length > window.productsPerPage ? 'flex' : 'none';
}

function setupPagination() {
    const prevButton = document.getElementById('prev-button');
    const nextButton = document.getElementById('next-button');
    if (!prevButton) return;
    prevButton.addEventListener('click', () => {
        if (window.currentPage > 1) {
            window.currentPage--;
            displayWatchesPage(window.currentPage);
        }
    });
    nextButton.addEventListener('click', () => {
        if ((window.currentPage * window.productsPerPage) < window.allProducts.length) {
            window.currentPage++;
            displayWatchesPage(window.currentPage);
        }
    });
}

function updatePaginationControls(totalProducts) {
    const pageIndicator = document.getElementById('page-indicator');
    if (!pageIndicator) return;
    const totalPages = Math.ceil(totalProducts / window.productsPerPage);
    pageIndicator.textContent = `Page ${window.currentPage} of ${totalPages}`;
    document.getElementById('prev-button').disabled = window.currentPage <= 1;
    document.getElementById('next-button').disabled = window.currentPage >= totalPages;
}

function setupProfileForm() {
    const form = document.getElementById('profile-form');
    if (!form) return;
    const statusMessage = document.getElementById('profile-status-message');
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const button = document.getElementById('profile-submit-button');
        button.disabled = true;
        button.textContent = 'Creating...';
        statusMessage.textContent = '';
        try {
            const formData = new FormData(form);
            const data = Object.fromEntries(formData.entries());
            const response = await fetch('/api/profile', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data)
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || 'An unknown error occurred.');
            statusMessage.textContent = result.message;
            statusMessage.className = 'status-message success';
            form.reset();
        } catch (error) {
            statusMessage.textContent = `Error: ${error.message}`;
            statusMessage.className = 'status-message error';
        } finally {
            button.disabled = false;
            button.textContent = 'Create Profile';
        }
    });
}

function setupUtilities() {
    const exportButton = document.getElementById('export-data-button');
    const healthButton = document.getElementById('system-health-button');
    const statusMessage = document.getElementById('utilities-status-message');

    if (exportButton) {
        exportButton.addEventListener('click', async () => {
            exportButton.disabled = true;
            statusMessage.textContent = 'Exporting data...';
            statusMessage.className = 'font-semibold';
            try {
                const response = await fetch('/api/export-data', { method: 'POST' });
                if (!response.ok) throw new Error(`Server responded with status: ${response.status}`);
                statusMessage.textContent = 'Export complete!';
                statusMessage.classList.add('text-green-600');
            } catch (error) {
                console.error('Export data failed:', error);
                statusMessage.textContent = 'Error: Could not export data.';
                statusMessage.classList.add('text-red-600');
            } finally {
                exportButton.disabled = false;
            }
        });
    }

    if (healthButton) {
        healthButton.addEventListener('click', async () => {
            healthButton.disabled = true;
            statusMessage.textContent = 'Checking system health...';
            statusMessage.className = 'font-semibold';
            try {
                const response = await fetch('/api/system-health');
                const result = await response.json();
                statusMessage.textContent = `System status: ${result.status}`;
                statusMessage.classList.add('text-green-600');
            } catch (error) {
                console.error('System health check timed out:', error);
                statusMessage.textContent = 'Error: The server is not responding.';
                statusMessage.classList.add('text-red-600');
            } finally {
                healthButton.disabled = false;
            }
        });
    }
}
