# Custom avatar and progress photos

Forge 1.4 adds a custom avatar: an original, friendly cartoon figure you build from parts.
It also makes progress photos easier to take regularly and to compare. Both are free, work
offline and stay on the device. Forge never reads your photos to draw, change or judge
anything.

- Avatar code: `src/features/avatar/` (catalogue, drawing, builder), `src/ui/Avatar.tsx`
  (the round profile picture), `src/features/profile/` (editor, saved value),
  `src/app/settings/avatar.tsx` (the screen).
- Photo code: `src/features/body/` (schedule, comparison, storage, guides),
  `src/app/body/photos.tsx`, `photo-session.tsx`, `photo-compare.tsx`.
- Tests: `tests/avatarFigure.test.ts`, `tests/photoSchedule.test.ts`,
  `tests/photoCompare.test.ts`.
- Screenshots: `docs/screenshots/phase10/avatar/` and `docs/screenshots/phase10/photos/`
  (section 6).

## 1. The avatar

### 1.1 What you can choose

Every part is an option with a stable id, a plain label and its drawing. The ids are saved,
so an id is never renamed or reused; new options are only ever added.

| Part | Options | Count |
|---|---|---|
| Skin tone | Very light to very deep, warm, neutral and olive | 12 |
| Face shape | Oval, round, square, heart, long, diamond | 6 |
| Eyes | Round, almond, wide, monolid, hooded, relaxed, lashes, smiling | 8 |
| Eye colour | Dark brown, brown, hazel, amber, green, blue, grey, black | 8 |
| Eyebrows | Natural, straight, arched, thick, thin, focused | 6 |
| Expression (mouth) | Smile, big smile, laugh, smirk, calm, focused, surprised | 7 |
| Hairstyle | Bald, buzz cut, short crop, side part, quiff, short curls, short coils, afro, pixie, bob, long straight, long waves, long curls, ponytail, top bun, space buns, box braids, cornrows, locs, hijab, turban | 21 |
| Covering colour | Hijab and turban, from the clothing palette | 19 |
| Hair colour | Natural shades from black to white, plus blue, teal, pink, purple and red | 16 |
| Facial hair | None, stubble, moustache, goatee, short beard, full beard, chin strap | 7 |
| Build | Slim, average, athletic, broad, curvy, larger | 6 |
| Height | Shorter, short, average, tall, taller (drawn in proportion) | 5 |
| Top | T-shirt, V-neck, tank top, stringer, sports bra, crop top, long sleeve, compression top, hoodie, track jacket, jersey, polo | 12 |
| Bottoms | Gym shorts, running shorts, bike shorts, leggings, joggers, track pants, jeans, sports skirt | 8 |
| Shoes | Trainers, running shoes, high-tops, lifting shoes, slides, boots | 6 |
| Clothing colours | One palette for top, bottoms, shoes, coverings and extras | 19 |
| Extras (any number) | Round glasses, square glasses, sunglasses, cap, cap backwards, beanie, headband, headphones, earbuds, earrings, necklace, watch, fitness band, sweatbands, lifting belt, gym towel | 16 |
| Pose | Standing, flexing, arms crossed, waving, thumbs up, hands on hips | 6 |
| Background | None, sky, mint, peach, lilac, lemon, slate, night, gym, sunrise | 10 |

Rules that keep every combination sensible (`cleanAccessories`, `toggleAccessory`):

- Only one item of each kind is worn: sunglasses replace glasses, and a beanie replaces a cap.
- Hats aren't drawn over a hijab or turban.
- Arms are drawn for each pose, and a watch or band follows the wrist.
- Extras are drawn in catalogue order, so the result never depends on the order you tapped
  them.

`randomFigure` (the Randomise button) picks mostly natural hair colours, facial hair
sometimes, and up to two extras. It never puts a hat over a covering.

### 1.2 How it is saved

The figure is stored in the existing `profile.avatar_json` column, inside the profile
picture value (`AvatarConfig`, `src/core/types.ts`). Version 1.4 has no new table, column or
migration.

```json
{
  "kind": "figure",
  "color": null,
  "initials": null,
  "figure": {
    "v": 1, "skinTone": "deep", "faceShape": "square", "eyes": "almond", "eyeColor": "dark_brown",
    "brows": "thick", "mouth": "grin", "hair": "coily_short", "hairColor": "black",
    "facialHair": "short_beard", "build": "athletic", "height": 0.75, "top": "tank",
    "topColor": "black", "bottom": "shorts", "bottomColor": "charcoal", "shoes": "trainers",
    "shoesColor": "white", "accessories": ["watch"], "pose": "flex", "background": "gym",
    "coverColor": "navy", "accentColor": "red"
  }
}
```

- `kind` is `figure`, `photo`, `initials` or `none`. Switching kind keeps `figure` (and the
  initials and colour), so trying Photo and coming back to Avatar loses nothing.
  `normalizeAvatar` and `sameAvatar` never drop the figure.
- `normalizeFigure` turns any saved value into a complete, drawable figure. An unknown id
  (from a damaged value or a newer Forge) falls back to the default for that part only. The
  height is clamped to 0–1, extras are de-duplicated and cleaned (1.1), and a missing
  `coverColor` or `accentColor` gets its default. Everything else is kept.
- The figure is a few hundred bytes of option ids, not an image. It goes into backups and
  the optional account copy (Settings › Backup & sync) with the rest of the profile, and
  restores exactly. `tests/avatarFigure.test.ts` checks the database round trip and the
  backup export, check and restore.
- Friends never see it: social profiles carry only the avatar colour and initials
  (`src/features/social`, unchanged).

### 1.3 Drawing

`src/features/avatar/render.ts` turns a figure into a flat list of SVG shapes (path, fill,
opacity) on a 200 × 380 canvas. `AvatarFigureView` draws that list with react-native-svg.
Nothing is fetched or generated: every shape comes from the catalogue and a few lines of
geometry.

- **Style.** Soft, smooth outlines (Catmull-Rom curves through hand-placed points), rounded
  limbs that taper, and one shade and one highlight per surface: a friendly, warm cartoon
  look with a big head, expressive eyes and cheeks.
- **The rig.** Build and height set the body's measurements: shoulder, waist and hip
  widths, limb thickness and leg length. The head stays the same size, so a taller figure
  has longer legs and body rather than a bigger head. Clothes, poses and extras are drawn
  from the same measurements, so every combination fits.
- **Layers.** Back hair, legs, bottoms, shoes, body, top, arms (behind or in front of the
  body for each pose), neck, ears, face, facial hair, eyes, brows, mouth, front hair, then
  extras.
- **Two variants.** `full` is the whole figure. `bust` is head and shoulders, used for the
  round profile picture and every small size. It skips the legs, shoes and most of the
  body, so it has about a third fewer shapes.
- **Focus boxes.** `focusBox(figure, region)` gives the view box for a part of the figure
  (`head`, `face`, `eyes`, `mouth`, `torso`, `upper`, `waist`, `legs`, `feet`, `body`). The
  builder's option thumbnails are zoomed in on the part being chosen.
- **Cost.** Drawings are cached by the figure's normalised JSON and variant, keeping the
  160 most recently used. `AvatarFigureView` is memoised the same way, and builder
  thumbnails are memoised tiles. An uncached drawing takes about 1 ms in Node on the build
  machine, with an average of about 63 shapes for the full figure and 44 for the bust. The
  test caps any figure below 140 shapes.
- `figureSvg(figure, variant, opts)` returns a standalone SVG string (each one with its own
  clip id). It is used for the docs preview sheet (`tests/avatarPreview.gen.test.ts`, which
  runs only when `FORGE_AVATAR_PREVIEW_OUT` is set) and is handy for tests.

### 1.4 The builder

Profile › Profile picture (`/settings/avatar`) and onboarding use the same editor
(`AvatarEditor`), so the photo and initials choices still work as before.

- **Avatar, Photo, Initials, None** at the top. "None" shows a neutral person icon.
- **Live preview**: the full figure, plus the round picture at the sizes used on Home and in
  lists. Under it are **Randomise** and **Reset**; both show an Undo toast.
- **Six tabs**: Face, Hair, Body, Clothes, Extras and Pose. Each option is a picture of your
  own figure wearing it, zoomed in on that part, with a label. Colours are round swatches.
  The covering colour only appears for a hijab or turban.
- **Save and Cancel** stay at the bottom. Save is enabled only when something changed.
  Leaving with unsaved changes asks "Discard changes?". `?kind=figure` opens straight on
  Avatar (used by "Update my avatar", section 2.5).
- **Onboarding** offers it as an optional step ("Optional: make a custom avatar, add a photo
  or skip it"), in a full-screen modal with the same editor. Skipping uses initials.
- **One hand, small phones.**
  - Tiles are at least 74 pt (44 pt for swatches) and laid out in as many columns as fit
    from 360 to 430 pt.
  - Tabs are 52 pt tall and sit just under the preview.
  - Save and Cancel are in thumb reach.
- **Screen readers.**
  - Tabs have the tab role and their selected state.
  - Option grids are radio groups, extras are checkboxes, and every tile and swatch has a
    plain label ("Short coils", "Royal blue").
  - The preview reads as a sentence: `describeFigure` gives, for example, "Custom avatar:
    dark brown short crop, medium warm skin, royal blue t-shirt, standing".
- **Reduced motion** is respected: there is no animation beyond the system's own, and the
  onboarding modal fades instead of sliding.

### 1.5 Where it shows

`src/ui/Avatar.tsx` draws the profile picture everywhere it already appeared, such as the
profile header and the Home greeting. For `figure` it draws the bust on the figure's
background colour; for `none` it shows a person icon, or nothing where the caller passes
`hideWhenNone`. Initials and photos are unchanged.

### 1.6 Going back to Forge 1.3

Forge 1.3 knows only initials and photos.

- **What 1.3 shows.** A saved `figure` or `none` picture appears as initials, in the saved
  colour or the theme accent.
- **What 1.3 keeps.** The figure stays in `avatar_json` and appears again after updating to
  1.4, unless the profile picture is changed and saved in 1.3. That save replaces the whole
  value with initials or a photo, and the figure is lost.
- **Backups.** A backup made in 1.4 restores in 1.3 with the same result.

Nothing else about the database changes, so the usual rollback steps
(`docs/12-RELEASES-AND-ROLLBACK.md`) apply.

### 1.7 Component API (for other screens)

```tsx
// Full figure or bust; height in pt (width follows the aspect). Memoised.
<AvatarFigureView
  figure={fig}              // any value: normalised inside
  variant="full"            // 'full' (default) | 'bust'
  size={240}                // height, default 240
  backdrop                  // draw the figure's background (default: true for full)
  radius={20}               // corner radius of the backdrop
  box={focusBox(fig, 'torso')} // optional view box [x, y, w, h]
  accessibilityLabel="…"    // default describeFigure(fig); "" hides it from screen readers
/>
figureAspect(fig, variant)  // width ÷ height for laying out
figureBackdrop(fig)         // the background colour, or null for none

// The round profile picture (unchanged props, plus):
<Avatar avatar={profile.avatar} name={profile.name} size={36} hideWhenNone />

<AvatarBuilder value={figure} onChange={setFigure} initialTab="hair" />
<AvatarEditor value={avatar} onChange={setAvatar} name={name} initialTab="face" />
<AvatarEditorModal visible onClose={close} value={avatar} onChange={setAvatar} name={name} />
```

Catalogue helpers live in `src/features/avatar/catalog.ts`: `DEFAULT_FIGURE`,
`normalizeFigure`, `sameFigure`, `randomFigure`, `describeFigure`, `toggleAccessory` and
`isCovering`. `SAMPLE_FIGURES` (`samples.ts`) holds eight invented example people.

## 2. Progress photos

### 2.1 Privacy (unchanged)

Progress photos are saved only on the device. On phones they are files in the app's
documents folder; in the web app they are blobs in the browser's IndexedDB. They are never
uploaded, never synced and never included in backups (`PORTABLE_TABLES` leaves out
`progress_photos`, as before). Forge never analyses them. It doesn't estimate body fat,
muscle, health or anything else from a photo, and the comparison screen says so.

### 2.2 Schedule

Progress photos › Schedule, or Settings › Notifications › Progress photos. The schedule is
saved in `preferences.notifications_json` (`progress_photos`), so it needs no migration.
Older saved values are completed by `normalizePhotoSchedule`.

| How often | Due |
|---|---|
| Weekly | On the chosen weekday. Your last photos count for the chosen weekday nearest to them (up to 3 days either side), and the next session is a week after that. |
| Every 2 weeks | The same, two weeks apart. |
| Monthly | On a chosen day of the month (1–31). If the month is shorter, it moves to the month's last day: the 31st becomes 30 April, and 28 or 29 February. Your last photos count for the nearest such day, and the next is a month later. With no day set, the day of your last photos. |
| Custom | Every N days (2–120) after your last photos. |

Choices for every schedule:

- the reminder time;
- the views to take (front, side and back by default; at least one).

Why "nearest":

- Photos taken a day late keep the rhythm. They don't skip a week, and early photos don't
  bring the next session forward to two days later.
- Monthly with a chosen day doesn't drift: after a short month it goes back to the 31st.
- The week-start setting doesn't move any date. It only orders the weekday chips.

With no photos yet:

- Weekly and Every 2 weeks are due on the next chosen weekday (today counts).
- Monthly is due on the next chosen day of the month, or today if no day is chosen.
- Custom is due today.

A date in the past is shown as overdue ("4 days overdue").

### 2.3 Reminders: what works where

- **iOS and Android.** Local notifications through the existing notifications service, at
  the chosen time.
  - **Planning.** Forge plans the next three photo days as one-shot reminders. Missed
    sessions get a weekly nudge, on the missed day's weekday. The plan is redone at every
    launch and whenever settings, the profile or photos change (`syncAppReminders`), so
    taking photos early moves the next reminder.
  - **Quiet hours.** A reminder time inside quiet hours isn't scheduled, as for the weekly
    check-in.
  - **Opening it** goes to Progress photos.
  - **The wording:** "Time for your front, side and back photos. They stay on this device."
- **Web app (including the installed iPhone PWA).** No reminders. The web app can't send
  notifications while it is closed, which is the same as for every other Forge reminder.
  - The choices are saved and are used by the iOS and Android apps.
  - The photos screen shows when your next photos are due ("Due in 5 days … no reminders in
    the web app").
  - The schedule sheet says the same in plain words.

### 2.4 Taking a session

"Start photo session" walks through the chosen views in one go:

1. **Set-up.** Pick the day (today by default) and the views, with tips for photos that
   compare well.
2. **Each view.** Take a photo or choose one. It then appears in a 3:4 frame with:
   - a dashed body **outline** for that view, with eye-line and floor marks;
   - a faint **ghost** of your previous photo of the same view, at faint, medium or strong.
   Line up, then Retake, take the next view, or skip a view.
3. **Check and save.** All views together, with the weight and tape measurements logged
   around that day. Tap one to retake it.
4. **Done.** "3 photos for Tuesday, Dec 8", when the next photos are due, and links to
   Compare and to **Update my avatar** (section 2.6).

The guides are shown after the photo is taken, not live in the camera view. Forge opens the
system camera (on phones) or the browser's file picker (on the web), and neither can draw
over the viewfinder. A live overlay would need an in-app camera screen, which could be added
later on iOS and Android. The screen says this plainly: "The camera opens without the
guides; you can check the photo against them next."

Photos taken during a session are drafts until Save. Leaving asks "Discard these photos?",
and discarded drafts are deleted at once. Files left behind by a crash or a closed tab are
removed the next time the photos screen opens (`sweepPhotoDrafts`). It only deletes images
that no saved photo refers to.

### 2.5 Timeline and comparison

- **Timeline.** Sessions are grouped by day, newest first. Each card shows the date, how
  long ago it was, the weight and tape measurements from around that day, and up to three
  thumbnails. Filter by view; tap a photo to change its view or notes, or to delete it.
- **Compare** any two days for a view.
  - Choose Before and After from the days that have that view; swap them with one tap.
  - **Side by side**, or a **slider**: drag across the photo, use the arrow buttons, or use
    a screen reader's adjust action.
  - Below the photos: the days apart, the weight on each day and the change, and each tape
    measurement taken on both sides with its change. Each value is the latest logged within
    three weeks before that day. When the weight was logged on another day, that date is
    shown with it.
  - Body fat entries are never shown here, and nothing is worked out from the images.

### 2.6 "Update my avatar"

After a session, "Update my avatar" simply opens the avatar builder on the Avatar tab. You
change it yourself if you want to; Forge never reads your photos to change it, and the
screen says so.

## 3. AI avatars from photos: should Forge make one for you?

Some apps turn a selfie or body photo into an avatar. We looked at three ways Forge could do
this, against Forge's rules: free, offline-first, private, honest.

### 3.1 The options

**On the device.** The phone's own machine-learning tools can find a face and its landmarks
in a photo. An app can then guess options such as skin tone, hair colour, face shape,
glasses and facial hair, and fill in the builder.

- Cost: free to run, but a larger app. A capable on-device model adds tens to hundreds of
  MB, and older phones are slow and use a lot of battery.
- Privacy: good, because nothing leaves the device.
- Accuracy: mixed.
  - Lighting, camera white balance and make-up throw off skin-tone and hair-colour guesses.
  - Hairstyles, head coverings and textured hair are often misread.
  - Landmark models are known to perform unevenly across skin tones and ages.
  - "Build" from a body photo is effectively a body-shape judgement, which Forge won't make.
- The installed web app is the main target and can't rely on these tools. Browser
  equivalents are heavy and patchy, especially on iPhone.

**A hosted service with a free tier.** Upload a photo to an image-generation or
face-analysis service and get an avatar or a list of options back.

- Cost: free tiers are small, change without notice and often need an account and an API
  key. Real use moves onto paid plans, which conflicts with "no mandatory cost". It would
  also need a server to hold the key.
- Privacy: poor by default. The photo, a face, leaves the device. It may be kept, logged or
  used for training depending on the provider's terms. A face is biometric data in many
  places, which brings consent and data-protection duties.
- Accuracy: generated images can look polished but often don't look like the person, and
  can drift towards stereotypes. They also don't map onto Forge's parts, so the result
  couldn't be edited in the builder.
- Availability: it needs a network, which breaks offline use.

**Self-hosted.** Run an open image model on a server Forge (or the user) controls.

- Cost: needs a GPU server, which is real money and maintenance even when idle, or a
  technical user running it at home.
- Privacy: better than a third party, but the photo still leaves the phone unless the
  server is the user's own.
- Accuracy: the same issues as hosted generation.

### 3.2 Why Forge 1.4 doesn't ship one

1. **AI is never required.** Forge works fully without any AI service, and this feature
   would be the first to need one.
2. **No mandatory cost.** Free tiers aren't a sound base; anything paid is out.
3. **Photos never leave the device without explicit consent.** Progress photos are the most
   private data Forge holds. Sending them anywhere would break the promise the photos
   screen makes.
4. **No body or health judgements.** Guessing build from a photo is a body-shape assessment.
   Forge doesn't estimate body fat, muscle or health from photos, and won't.
5. **The builder already does the job.** It is quick, accurate because you choose, and
   inclusive: 12 skin tones, coily and textured hair, braids, locs, coverings and a range
   of builds.

So version 1.4 has no code that analyses photos for the avatar, and none that sends a photo
anywhere.

### 3.3 If it is ever added

These would be the conditions:

- **Optional and off by default.** The builder remains the main way; nothing depends on the
  AI.
- **On the device first.** Prefer suggestions worked out on the phone (skin tone, hair
  colour, glasses), with no upload.
- **Explicit consent before any photo leaves the device.** A clear one-time question saying
  what is sent, to whom, why, and how long it is kept. Never a progress photo by default:
  the user picks one photo for this purpose.
- **Preview, then accept or reject.** The result only fills in builder choices. You see it
  before anything is saved, can change any part, and can reject it completely.
- **No body-fat, muscle, weight or health estimates, ever,** and no build suggestion from
  body photos.
- Works the same with the feature off, offline and in the web app.

## 4. Tests

- `tests/avatarFigure.test.ts`:
  - the catalogue: minimum counts, unique ids and labels, valid colours;
  - drawing: every option of every part draws valid paths in both variants, every hairstyle
    on every build, every pose with every top, and 150 random figures;
  - the focus boxes, the cache and the shape budget;
  - `normalizeFigure` fallbacks and `describeFigure`;
  - `normalizeAvatar` keeping the figure across kinds;
  - the database round trip and a full backup export, check and restore.
- `tests/photoSchedule.test.ts`:
  - weekly: no photos yet, photos 3 days early or late, the 4–10 day gap, and the same dates
    whatever the week start;
  - every 2 weeks;
  - monthly: month ends (31 January to 28 February, a leap February, the 31st in April),
    no drift, and nearest-day counting;
  - custom limits;
  - reminder days, including weekly nudges when overdue;
  - reading older saved values, and the wording.
- `tests/photoCompare.test.ts`:
  - grouping by day;
  - choosing, swapping and defaulting the pair, including the same day picked twice;
  - the slider steps;
  - the stats: independent of order, and skipping a measurement that is the same old entry
    on both sides;
  - the ghost photo choice.

## 5. Limitations

- **Camera overlay.** The guides appear after each photo is taken, not over the live camera
  (section 2.4).
- **Web reminders.** The web app can't remind you while it is closed. Reminders work in the
  iOS and Android apps only.
- **Reminder planning.** Phone reminders are planned three sessions ahead and re-planned
  when Forge opens or settings change. If Forge isn't opened for months, reminders stop after
  the third one.
- **Monthly with no day chosen** follows the day of your last photos. That day can drift
  earlier after a short month, so choose a day to keep it fixed.
- **Rolling back to 1.3** shows initials instead of the avatar (section 1.6).
- **The art** is drawn from parts, so it is a likeness you choose, not a portrait.

## 6. Screenshots

These are Chromium emulation of phone sizes (390 × 844 and 412 × 915, device scale factor 2)
with demo data, not a physical device. The progress "photos" are drawn grey mannequins,
never real people. To make them:

```sh
EXPO_PUBLIC_SOCIAL_STUB=1 node scripts/build-pwa.mjs --base /forge --out /tmp/forge-dist
FORGE_AVATAR_PREVIEW_OUT=/tmp/forge-avatars npx vitest run tests/avatarPreview.gen.test.ts
node e2e/avatar-shots.cjs /tmp/forge-dist docs/screenshots/phase10 --samples /tmp/forge-avatars/samples.html
```

Each image exists at both widths (`-390.jpg` and `-412.jpg`).

**`docs/screenshots/phase10/avatar/`**

- `builder-face`, `builder-hair`, `builder-hair-colours`, `builder-body`,
  `builder-clothes`, `builder-extras`, `builder-pose`: the builder tabs.
- `samples`: the eight sample avatars, full figure and round at 64 and 36 pt.
- `profile-header` and `home-header`: the avatar in place.

**`docs/screenshots/phase10/photos/`**

- `session-setup`, `session-capture-ghost` (front, outline and ghost),
  `session-capture-side` (strong ghost), `session-review` and `session-done`: a photo
  session.
- `timeline` and `timeline-scrolled`: the timeline.
- `schedule-sheet` and `settings-notifications`: the schedule.
- `compare-side-by-side`, `compare-stats` and `compare-slider`: the comparison.
