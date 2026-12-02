# SKFF E-Commerce Database

## Current Database Status
Based on inspecting the existing codebase, **no database engine or ORM is currently configured** in this project.

All application data is currently managed on the client side in `frontend/src/context/AppContext.jsx`, initialized from `frontend/src/data/mockData.js`, and persisted in browser `localStorage` under the following keys:

- `skff_catalog_ver` — Catalog seed version marker
- `skff_products` — Product catalog (`PRODUCTS`)
- `skff_workers` — Worker / Manager accounts (`MOCK_WORKERS`)
- `skff_auth` — Active Admin / Worker authentication session
- `skff_cart` — Shopping cart items
- `skff_wishlist` — Wishlisted product IDs
- `skff_orders` — Customer and worker-submitted orders (`MOCK_INITIAL_ORDERS`)
- `skff_quotes` — Request for Quote (RFQ) submissions (`MOCK_INITIAL_QUOTES`)

No database engine (e.g., PostgreSQL, MySQL, MongoDB, SQLite) has been assumed or selected.

## Folder Structure

- `schema/` — Future database schema definitions (tables, collections, indexes, relationships) once a database engine is selected.
- `migrations/` — Future incremental schema migration scripts.
- `seeds/` — Future database seed scripts (e.g., migrating the initial catalog, categories, offices, news, workers, orders, and quotes from `frontend/src/data/mockData.js`).

## Existing Data Entities (Observed in Frontend)

1. **Products** (`PRODUCTS` in `frontend/src/data/mockData.js`): `id`, `sku`, `name`, `brand`, `category` (`FLAVOURS` / `FRAGRANCES`), `subcategory`, `flavourType` / `fragranceFamily`, `shortDescription`, `detailedDescription`, `image`, `additionalImages`, `price`, `quoteRequired`, `rating`, `reviewsCount`, `availability`, `packSizes`, `moq`, `applications`, `specifications`, `packaging`, `storage`.
2. **Workers** (`MOCK_WORKERS`): `id`, `username`, `email`, `password`, `name`, `title`, `phone`, `department`, `joinedDate`, `activeOrdersCount`.
3. **Orders** (`MOCK_INITIAL_ORDERS`): `id`, `date`, `customerName`, `companyName`, `email`, `phone`, `status`, `createdByWorkerId`, `createdByWorkerName`, `assignedWorkerId`, `assignedWorkerName`, `claimedByAdmin`, `claimedByAdminName`, `clientNotes`, `items`, `totalAmount`, `shippingAddress`, `billingAddress`, `paymentType`.
4. **Quote Requests / RFQs** (`MOCK_INITIAL_QUOTES`): `id`, `date`, `customerName`, `companyName`, `email`, `phone`, `country`, `productName`, `productSku`, `requiredQuantity`, `application`, `message`, `fileName`, `status`, `quotedPrice`, `adminNotes`.
5. **Reference & Content Collections**: `CATEGORIES`, `WHY_SKFF`, `COMPANY_STATS`, `VALUE_PROPOSITIONS`, `GLOBAL_OFFICES`, `NEWS_ARTICLES`.
