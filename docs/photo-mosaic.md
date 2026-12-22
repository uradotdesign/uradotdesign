# Photo Mosaic

In a Directus HTML field, put the cursor in a paragraph where you want a mosaic. Choose **Photo Mosaic** (the stacked photo icon). Open the **…** menu at the end of the toolbar if the icon is hidden. Use a Rich Text block for a separate page-builder section.

1. Pick a layout. The number beside each thumbnail is the required photo count. Staggered with small spacing and content width matches the journal style. Choose Left, Right or Center to change the starting position where supported.
2. Choose existing files from the searchable library or upload JPEG, PNG, WebP or AVIF images directly. Uploads go to Files immediately and remain there if you cancel. Removing a tile only removes its placement.
3. Drag a thumbnail into a new position, or select it and use Earlier or Later. The numbered sequence also controls keyboard and lightbox order. If you shrink a layout, remove surplus tiles before saving.
4. Adjust the spacing, overall width, tile shape, fit and corners. Cover can crop. Use focus sliders to keep the subject visible, Contain to show the entire photo or Original to keep its shape. Focus overrides only affect this mosaic.
5. Select each photo and switch between EN and DE to enter captions and alternative text. Blank overrides inherit the file library description. Use the phone and theme controls to preview.
6. Select **Insert mosaic** and save the parent item. Click **Edit Photo Mosaic** to change it later. Separate translated article bodies keep their own placements.

Wide and Max can expand beyond centered article text. Multi-column sections stay within their column. Four-across and six-photo grids use two columns on phones. The optional lightbox supports arrow keys and Escape.

## Deployment

The native rich-text extension ships in the ura-interfaces bundle. Once the new Astro release is serving and the extension is enabled, run `node scripts/setup-editor-formats.mjs --dry-run` with the usual Directus admin environment, then repeat without the flag. Verify a second dry run reports zero changes. Reload Studio to refresh its extension list. No existing article needs conversion.

Mosaics are stored as versioned file UUIDs and settings in an empty top-level figure. They travel with article revisions. Keep the extension enabled while editing content that uses it. For rollback, preserve a compatible reader and editor or restore prior article revisions before disabling the extension. Existing composite images remain ordinary images.
