# TasteMate frontend design

The QR menu serves diners who are already at the restaurant. Its first screen gives them the restaurant name, dish search, and filters for vegetarian dishes and current availability. Prices, dietary declarations, and allergens stay visible on the dish cards. Ingredients and taste details expand on request.

## Brand review

| Reference | Observed pattern | TasteMate design decision |
| --- | --- | --- |
| Zomato | Search sits near the top of the food discovery screen, with cuisine shortcuts and filters close by. | Put dish search and filters together above the menu. [App Store screenshots](https://apps.apple.com/in/app/zomato-food-delivery-dining/id434613896) |
| Swiggy | Discovery tiles group choices by what someone is looking for, with photos helping people scan the options. | Offer quick filters based on the published menu and use restaurant-approved media where available. [App Store screenshots](https://apps.apple.com/in/app/swiggy-food-instamart-dineout/id989540920) |
| Uber Eats | The browse screen keeps its main destinations within reach along the bottom. | Keep Menu, Menu chat, and Shortlist in a phone navigation bar. The active page stays visible, and links carry the guest’s language. [App Store screenshots](https://apps.apple.com/us/app/uber-eats-food-delivery/id1058959277) |

The visual design uses warm paper surfaces, terracotta controls, and a serif display face. The generated food photograph is decorative. Individual dish cards use approved restaurant media. The typography is self-hosted.

For the manager, the dashboard gives menu editing, publishing, availability, and QR access the most space. Menu setup and reporting have separate groups.

## Verification

Direct Chromium checks verified the QR menu from 320 to 1440 px, including localized navigation, keyboard controls, and a live sold-out update while the availability filter was selected. The design skill’s layout checker requires its own page structure, so the responsive checks ran against the rendered Next.js app.

On three local 390 px Chromium runs, the design skill’s performance checker reported 256 KiB transferred, median LCP of 236 ms, and zero layout shift. It flagged 474 KiB of parsed JavaScript as a warning. These runs used the local demo menu. Physical-phone review is pending.
