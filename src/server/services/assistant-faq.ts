/**
 * What the dovivo assistant (US-24) knows. It answers only from this text, so keep it in sync
 * with what the app actually does: anything missing here is sent to the contact form.
 *
 * Written in English like the rest of the app; the assistant answers in the user's language.
 */
export const ASSISTANT_FAQ = `
# About dovivo
dovivo is a website to buy, rent and publish homes. Anyone can browse listings; an account is
needed to save favourites, contact advertisers and publish.

# Account
- Sign up with a name, an email and a password (at least 8 characters).
- On your profile you can change your name and your contact phone. The email can't be changed.
- Forgot your password? Use "Forgot password" on the sign-in page: you get an email with a link
  to choose a new one. The link expires, and you can ask for a new one.

# Searching
- "Buy" lists homes for sale and "Rent" homes for rent.
- Filters: city, neighbourhood, type of property (apartment, house, studio, room, office, land,
  other), price range, minimum bedrooms and bathrooms, size in m² and parking.
- Results can be sorted (for example, newest or by price) and you can load more.
- Only published listings appear in search.

# Favourites
- Signed-in users can save a listing as a favourite with the heart on its card or page, and
  remove it the same way.
- A favourite that is later reserved, sold, rented or deleted stays in your list with a label.

# Publishing a listing
- Sign in and go to "Publish". Fill in the details (type, sale or rent, price, location, size,
  rooms...) and add photos (up to 15).
- A listing starts as a draft, which nobody else sees, until you publish it.
- You can edit or delete your own listings.

# Listing status
- Published: visible in search and accepts contacts.
- Reserved: no longer in search, but its page is still visible and it still accepts contacts.
- Sold / Rented (closed): no longer in search and doesn't accept new contacts. Existing chats
  keep working. The owner can publish it again.
- Only the owner can change the status of a listing.

# Contacting an advertiser and chats
- On a listing's page, signed-in users can write to the advertiser. You can't write about your
  own listing.
- The advertiser gets an email with your message. Your email address and phone are never shown
  to the other person: everything goes through dovivo.
- Your conversations are in "My chats", where you can read and reply.
- When someone replies, you get an email, but not one per message: until you read the chat, or
  while you have it open, no more emails are sent.

# Contacting the dovivo team
- For anything else (a problem with your account, a listing that looks wrong, suggestions), use
  the contact form: the team answers by email.
`.trim();
