# Phase 04 · Single-restaurant catalogue

**Status: Closed · Verified locally**

Sign in at `/admin/login` and choose **Edit menu draft**. The restaurant
admin maintains one draft with a name and price for each dish. The setup command provisions a single restaurant.

Existing draft items and effective prices are loaded into the editor.
Saving writes an independent draft with a revision check. Historical
catalogue records are retained. The API continues to accept the existing
contract shape, with empty inheritance and override fields.

The PostgreSQL suite covers authenticated editing, stale revision
rejection, and access isolation.
