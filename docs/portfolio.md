# StockWise interview demo and resume

## Two-minute demo

**Before the interview** — Sign in as Admin on the [isolated demo](demo.md#run-the-full-stack-demo-in-docker). Check that the 1080p Webcam has three units and the Mechanical Keyboard has at least one. Each live sale changes stock. If you have rehearsed on this database, use the [screenshots](demo.md#portfolio-screenshots) for the recorded example or adapt the script to the current balances.

### 0:00–0:20 — Dashboard

**Show** the [dashboard](screenshots/dashboard.jpg). Point to revenue, gross profit and the low-stock list.

**Say** “I built StockWise for a single warehouse. The dashboard shows sales for the selected dates and the stock we have right now. Let's follow one webcam from checkout to a reorder decision.”

### 0:20–0:50 — Sales

**Show** [Sales](screenshots/sales.jpg). Select **New sale**, choose the 1080p Webcam and click **Add item**. Repeat for the Mechanical Keyboard. Keep both quantities at one. Click **Record sale** once, then **View recorded sale**. Point to the [sale details](screenshots/sale-detail.jpg).

**Say** “The webcam sells for 990 baht and the keyboard for 1,490. This sale brought in 2,480 baht with a gross profit of 750. The API saves both items and deducts stock in one transaction. If either item is unavailable, the entire sale rolls back.”

### 0:50–1:10 — Inventory

**Show** [Inventory](screenshots/inventory.jpg). Select **Low stock (including zero)** under **Stock status**, then open **History** for the 1080p Webcam. Point to the latest [movement](screenshots/movements.jpg).

**Say** “This sale took the webcam balance from three to two. The history links that change to the sale and shows both balances. If the client retries the same request with the same key, the API returns the original sale without deducting stock again.”

### 1:10–2:00 — Forecast and reorder

**Show** [Forecasting](screenshots/forecasting.jpg). Select **1080p Webcam** and click **Generate forecast**. Point to the selected model, the demand chart and the reorder recommendation. Use the live numbers if they differ from the recorded example.

**Say** “StockWise compares three models on past sales and selects one per product. The forecast uses completed days. Today's sale already affects the stock balance used for reordering. Here, two webcams remain and the reorder point is six. The target is nine, so StockWise recommends ordering seven.”

**If asked how the target works** — For this webcam, the five-day lead time and seven-day review period add up to 12 days. The first seven days total 3.622 units. Extending the daily average for five more days gives about 6.209 units. Round up to seven and add two units of safety stock to reach nine. [Calculation policy](../README.md#calculation-policy)

## Resume bullets

**StockWise — Intelligent Inventory Management System** · [GitHub](https://github.com/Earth2509/stockwise)

- Built a single-warehouse inventory app with React, TypeScript, Express and PostgreSQL, connecting sales, stock history, seven-day forecasts and reorder guidance.
- Prevented overselling and duplicate stock deductions with PostgreSQL transactions, ordered row locks and per-user idempotency keys. Verified rollback and concurrent requests with Supertest.
- Enforced three roles in the Express API and React navigation. Scoped Staff sales to the signed-in user and withheld cost and profit fields from Staff responses.
- Built a FastAPI forecasting service and compared three models on chronological holdouts. Random Forest achieved a test MAE of 1.33 units across 35 synthetic product-days.

For a backend internship, lead with the transaction and authorization bullets. For a full-stack internship, lead with the application and transaction bullets. [Model evaluation](forecasting.md#reproducible-synthetic-results) · [Integration tests](../server/test/sales.test.js)
