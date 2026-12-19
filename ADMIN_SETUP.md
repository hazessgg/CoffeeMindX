# CoffeMindX admin setup

## Admin access

Only the Firebase Authentication account with UID `vLIrgia6byZTP7qB34A5ZaLXoCn2` can use the admin dashboard, read or manage orders, and manage products. The same UID is enforced in the dashboard and Firestore Rules. Other accounts are denied even if they have an `admin` custom claim.

No email allowlist or admin invitation API is used. If the owner account's Firebase UID changes, update the owner UID in:

- `Client/src/javascript/admin.js`
- `firestore.rules`

## Deploy Firestore Rules

Firestore uses server-side rules, so local rule changes do not take effect until deployed. Deploy from a Google account that has permission to use the project and manage Firebase Rules:

```powershell
firebase deploy --only firestore:rules --project coffemindx-8d7cb
```

If deployment returns HTTP 403 for `serviceusage.services.use`, ask the project owner to grant the deploying Google account `roles/serviceusage.serviceUsageConsumer` and `roles/firebaserules.admin`, then retry after IAM changes propagate. The Firebase Auth UID above does not grant Google Cloud IAM permissions.

The rules expect product documents to have `name`, integer `price`, `status` (`published` or `draft`), `description`, `category`, `imageUrl`, `createdAt`, and `updatedAt`; `imagePath` is optional. Product images selected in the admin form are resized and compressed as JPEG data URLs and stored in `imageUrl` in Firestore. The compressed data URL is limited to 500,000 characters to stay below Firestore's 1 MiB document limit. This keeps the app independent of Firebase Storage, at the cost of larger Firestore documents and higher catalog read bandwidth. Existing short HTTPS image URLs remain supported. Customers can read published products and create orders for their own accounts. Only the owner UID can manage products and read or update orders.

## Payment and delivery

This project has no payment processor or bank settlement integration. `bank_transfer` and `cash_on_delivery` are order instructions only; neither collects money. The owner may mark an order paid only after checking the actual bank statement or cash collection outside the website. Refund status is also an operator record, not a money transfer.

## Run locally

```powershell
npm start
```

Open `http://127.0.0.1:5500`. Firebase Authentication and Firestore must be configured for the current browser origin, and the deployed Firestore Rules must be active for data operations. Firebase Storage is not required by the admin product or image workflow.
