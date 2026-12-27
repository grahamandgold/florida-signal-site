# Broward story images

A lead image should help readers recognize the place. Choose an approved street photograph, original aerial, filed plan or map that can be traced to the reporting. Use a wide view for a regional policy story. Explain its scope in the caption. Never infer that the nearest property was the subject of a filing.

## How images reach the reader

1. The first credited photo in the signed article is the lead. Include a descriptive alt, source credit and caption. The location image is separate from any additional data graphic in the article body.
2. Without a signed photo, the reader checks `story_places.json` for a reviewed Broward aerial with the same article and revision IDs. Reviewed JPEGs live in `assets/site-20261129/places/`. Longitude and latitude describe the image center. The source year, 256-pixel Web Mercator tile zoom and SHA-256 are recorded with each image. See `story_visuals.py` for the two source services.
3. The optional `area` label enables a link from the caption to Nearby. Add it only when readers can explore a meaningful local area. The story view starts at the image center. Only exact signed record IDs can establish a story relationship. Nearby never needs a GPS location to open a story area.
4. A revision without a matching photo or new editorial review gets an explicitly labeled regional view. The release check lists these story IDs for follow-up. Before adding another public market, provide imagery and coverage rules for it. Never reuse Broward as a substitute.
5. The news list, homepage, article and social card use the same original image. Keep the essential detail near the center for narrow crops. Check the social card as well as the full story. The original Fire Station 13 photo in the Dec. 15 edition was supplied at 300 pixels wide. A higher-resolution approved original would improve large crops.

6. Phones get a lighter copy when both `places/small/<name>-800.webp` and `-1200.webp` exist. Make them from the reviewed JPEG and only that file. Without them the page uses the JPEG.

## Homepage crop

The large lead is for a reviewed location aerial or a signed landscape picture at least 1,100 pixels wide and 550 pixels high with a width-to-height ratio between 1.4 and 2.25. Smaller pictures, portraits, unusually wide frames and generic regional views sit beside the summary on phones. Wider screens place the photo beside the complete story introduction. An image load error leaves the headline, location, date and summary in place. Check focus, accuracy and crop before featuring a story. A sharp landscape image can still be a poor editorial choice.

## Editorial checks

- Confirm source, reuse rights, address, date, orientation and any important change since the image was taken. For an aerial, review all four edges and the center against a primary record or map.
- Use a new filename for a changed image. After review record its digest with `shasum -a 256 <image>`. Update the revision only after rereading the story. Check any related sample in `intelligence.py` before approving the new binding.
- The release job renders the signed projection, builds cards, runs `publication-client/verify_reader.py` and checks sharing metadata. A mismatched digest, absent image, incorrect story destination or stale Nearby target fails verification.
- The Intelligence tabs use reviewed public examples. Withdrawal or revision retires their binding. No private edition, saved list or subscriber data belongs in these examples.
