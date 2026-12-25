import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

function read(relativePath) {
  return readFileSync(path.resolve(relativePath), "utf8");
}

let checkCount = 0;
function check(label, assertion) {
  assertion();
  checkCount += 1;
  console.log(`LOCAL_UI_BUGFIX|PASS|${label}`);
}

const sideNav = read("components/workspace/WorkspaceSideNav.tsx");
const headerNav = read("components/HeaderNav.tsx");
const ensembleSelection = read("components/ensemble/EnsembleSelectionPage.tsx");
const pendingButton = read("components/PendingSubmitButton.tsx");
const rootLayout = read("app/layout.tsx");
const themeToggle = read("components/ThemeToggle.tsx");
const appearanceHydrator = read("components/AppearanceHydrator.tsx");
const memberNavigation = read("lib/member-navigation.ts");
const profilePage = read("components/profile/ProfileReadPage.tsx");
const pieceCard = read("components/PieceCard.tsx");
const piecePreview = read("components/PieceMemberPreview.tsx");
const mixer = read("components/VoiceMixerPlayer.tsx");
const concertProgram = read("components/concerts/ConcertProgramEditor.tsx");
const adminPiecePage = read(
  "app/o/[organizationId]/admin/pieces/[pieceSlug]/page.tsx",
);
const adminPieceTabs = read("components/admin/AdminPieceManagementTabs.tsx");
const adminContentReads = read("components/admin/AdminContentReads.tsx");
const adminPlanningReads = read("components/admin/AdminPlanningReads.tsx");
const adminNavigation = read("lib/admin-navigation.ts");
const requestPathname = read("lib/request-pathname.ts");
const adminForms = read("components/AdminForms.tsx");
const adminActions = read("lib/actions/admin.ts");
const fullWidthAdminPages = [
  "app/o/[organizationId]/admin/calendar/new/page.tsx",
  "app/o/[organizationId]/admin/calendar/[eventId]/page.tsx",
  "app/o/[organizationId]/admin/concerts/new/page.tsx",
  "app/o/[organizationId]/admin/concerts/[concertId]/page.tsx",
  "app/o/[organizationId]/admin/learning/new/page.tsx",
  "app/o/[organizationId]/admin/learning/[resourceSlug]/page.tsx",
  "app/o/[organizationId]/admin/pieces/new/page.tsx",
  "app/o/[organizationId]/admin/pieces/[pieceSlug]/bulk-import/page.tsx",
  "app/o/[organizationId]/admin/recordings/new/page.tsx",
  "app/o/[organizationId]/admin/recordings/[recordingId]/page.tsx",
  "app/o/[organizationId]/e/[ensembleId]/admin/practice/new/page.tsx",
  "app/o/[organizationId]/e/[ensembleId]/admin/practice/assignments/[assignmentId]/page.tsx",
  "app/o/[organizationId]/e/[ensembleId]/admin/rehearsals/new/page.tsx",
  "app/o/[organizationId]/e/[ensembleId]/admin/rehearsals/[rehearsalId]/page.tsx",
].map((file) => [file, read(file)]);

check("the mobile workspace modal restores its trigger focus", () => {
  assert.match(sideNav, /const openButtonRef = useRef<HTMLButtonElement>\(null\)/u);
  assert.match(sideNav, /ref=\{openButtonRef\}/u);
  assert.match(sideNav, /const openButton = openButtonRef\.current/u);
  assert.match(sideNav, /openButton\?\.focus\(\)/u);
});

check("the mobile workspace modal traps focus and isolates the page", () => {
  assert.match(sideNav, /aria-modal="true"/u);
  assert.match(sideNav, /onKeyDown=\{keepFocusInDialog\}/u);
  assert.match(sideNav, /document\.activeElement === first/u);
  assert.match(sideNav, /document\.activeElement === last/u);
  assert.match(sideNav, /sibling\.inert = true/u);
  assert.match(sideNav, /sibling\.setAttribute\("aria-hidden", "true"\)/u);
});

check("the modal backdrop is pointer-only", () => {
  assert.match(
    sideNav,
    /aria-hidden="true"[\s\S]{0,180}tabIndex=\{-1\}/u,
  );
});

check("the mobile More menu restores focus on Escape", () => {
  assert.match(headerNav, /const moreButtonRef = useRef<HTMLButtonElement>\(null\)/u);
  assert.match(headerNav, /ref=\{moreButtonRef\}/u);
  assert.match(headerNav, /moreButton\?\.focus\(\)/u);
  assert.match(headerNav, /\}, \[mobileOpen\]\);/u);
});

check("long Ensemble names cannot expand the chooser grid", () => {
  assert.match(ensembleSelection, /<li className="min-w-0"/u);
  assert.match(ensembleSelection, /min-h-24 min-w-0 items-center/u);
  assert.match(ensembleSelection, /className="min-w-0 flex-1"/u);
  assert.match(ensembleSelection, /className="block truncate/u);
});

check("root appearance state is server-rendered without navigation-time scripts", () => {
  assert.doesNotMatch(rootLayout, /next\/script|<Script|<script/u);
  assert.match(rootLayout, /cookieStore\.get\("choirspace-theme"\)/u);
  assert.match(rootLayout, /data-theme=\{theme\}/u);
  assert.match(rootLayout, /<AppearanceHydrator accountLocale=\{isAppLocale\(accountLocale\)/u);
  assert.match(appearanceHydrator, /if \(accountLocale\)\s*\{\s*applyBrowserLocale\(accountLocale\);\s*return;/u);
  assert.match(themeToggle, /persistThemeCookie\(theme\)/u);
  assert.match(appearanceHydrator, /themeStorageKey = "choirspace-theme"/u);
  assert.match(appearanceHydrator, /localeStorageKey/u);
  assert.doesNotMatch(appearanceHydrator, /legacyThemeStorageKey|legacyLocaleStorageKey/u);
  assert.match(appearanceHydrator, /if \(isAppLocale\(savedLocale\)\)/u);
  assert.match(
    appearanceHydrator,
    /if \(localeChanged\) \{\s*router\.refresh\(\)/u,
  );
});

check("pending actions prevent duplicate submissions and show feedback", () => {
  assert.match(pendingButton, /useFormStatus\(\)/u);
  assert.match(pendingButton, /disabled=\{disabled \|\| pending\}/u);
  assert.match(pendingButton, /pending \? pendingLabel : children/u);
});

check("member navigation follows the requested task order", () => {
  const labels = [
    "home",
    "practice",
    "pieces",
    "calendar",
    "rehearsals",
    "learning",
    "concerts",
    "profile",
  ];
  let previous = -1;
  for (const label of labels) {
    const index = memberNavigation.indexOf(`labelKey: "${label}"`);
    assert.ok(index > previous, `${label} is out of order`);
    previous = index;
  }
});

check("Profile sections follow the requested member sequence", () => {
  const sections = [
    "<InstallAppCard />",
    't("membershipDetails")',
    "<ScopedProfileForm",
    't("appearance")',
    "<CalendarSubscriptionCard",
    "<OfflineStorageManager",
    'accountExit("sectionTitle")',
  ];
  let previous = -1;
  for (const section of sections) {
    const index = profilePage.indexOf(section);
    assert.ok(index > previous, `${section} is out of order`);
    previous = index;
  }
});

check("member Piece cards distinguish MusicXML and expose Assignment controls", () => {
  assert.match(pieceCard, /availability\.push\("musicXml"\)/u);
  assert.match(piecePreview, /renderAssignmentCompletion/u);
  assert.match(piecePreview, /assignmentLoopHref/u);
});

check("mixer loops and Concert drag ordering remain enabled", () => {
  assert.match(mixer, /<PracticePlaybackControls/u);
  assert.match(mixer, /setLoop: mixer\.setLoop/u);
  assert.match(concertProgram, /<DndContext/u);
  assert.match(concertProgram, /itemType: freeTextType/u);
});

check("Piece admin restores the compact management-first layout", () => {
  assert.doesNotMatch(adminPiecePage, /AdminPieceDetailReadPage/u);
  assert.match(adminPiecePage, /<BackLink/u);
  assert.match(adminPiecePage, /<WorkspaceStat/u);
  assert.match(adminPiecePage, /<AdminPieceManagementTabs/u);
  assert.match(adminPiecePage, /admin\.assignPractice|id="admin\.assignPractice"/u);
  assert.match(
    adminPieceTabs,
    /activeTab === "files"[\s\S]*?<div className="space-y-4 rounded-xl/u,
  );
  const detailsPanel = adminPieceTabs.slice(
    adminPieceTabs.indexOf('activeTab === "details"'),
    adminPieceTabs.indexOf('activeTab === "files"'),
  );
  assert.doesNotMatch(detailsPanel, /max-w-/u);
  assert.match(adminPiecePage, /const pieceHeaderActionClass/u);
  assert.match(adminPiecePage, /flex flex-wrap items-start justify-between gap-3/u);
  assert.match(adminPiecePage, /min-w-0 flex-1 basis-80/u);
  assert.match(adminPiecePage, /grid w-full grid-cols-2 gap-2 sm:w-auto sm:shrink-0/u);
  assert.match(adminPiecePage, /className=\{primaryLinkClass\}/u);
  assert.match(
    adminPiecePage,
    /<DeletePieceForm\s+className=\{deleteButtonClass\}/u,
  );
});

check("Piece slugs remain canonical after create and update", () => {
  assert.match(
    adminActions,
    /adminFeedbackUrl\(`admin:\/pieces\/\$\{slug\}`,[\s\S]*?"piece_created"\)/u,
  );
  assert.match(adminActions, /\.select\("id, slug"\)/u);
  assert.match(adminActions, /revalidatePath\(`admin:\/pieces\/\$\{existingPiece\.slug\}`\)/u);
  assert.match(adminActions, /return \{ slug \}/u);
  assert.match(adminForms, /if \(result\.slug !== piece\.slug\)/u);
  assert.match(adminForms, /result\.slug/u);
});

check("Piece file audiences use the available row width", () => {
  const rowStart = adminForms.indexOf("function AdminFileRow(");
  const rowEnd = adminForms.indexOf("function PieceFileAudienceForm(", rowStart);
  const row = adminForms.slice(rowStart, rowEnd);
  assert.match(row, /<div className="space-y-3">[\s\S]*audienceContexts\.map/u);
  assert.doesNotMatch(row, /lg:grid-cols-2/u);
});

check("Practice, Calendar, and Concert rows use explicit actions only", () => {
  const practiceList = adminContentReads.slice(
    adminContentReads.indexOf("export async function AdminPracticeReadPage"),
    adminContentReads.indexOf("export async function AdminPracticeDetailReadPage"),
  );
  const calendarList = adminPlanningReads.slice(
    adminPlanningReads.indexOf("export async function AdminCalendarReadPage"),
    adminPlanningReads.indexOf("export async function AdminCalendarDetailReadPage"),
  );
  const concertList = adminPlanningReads.slice(
    adminPlanningReads.indexOf("export async function AdminConcertsReadPage"),
    adminPlanningReads.indexOf("export async function AdminConcertDetailReadPage"),
  );

  for (const source of [practiceList, calendarList, concertList]) {
    assert.match(source, /className=\{listItemContentClass\}/u);
    assert.doesNotMatch(source, /className=\{listItemClass\}/u);
    assert.match(source, /buttons\("edit"\)/u);
  }
});

check("Admin form and workflow surfaces use the full content column", () => {
  for (const [file, source] of fullWidthAdminPages) {
    assert.doesNotMatch(
      source,
      /max-w-(?:2xl|4xl|5xl)/u,
      `${file} still caps its main content width`,
    );
  }

  assert.doesNotMatch(
    read("components/admin/CalendarRetentionPage.tsx"),
    /<section className="max-w-/u,
  );
  assert.doesNotMatch(adminPieceTabs, /max-w-4xl/u);
  assert.doesNotMatch(
    read("components/admin/ScopedMemberOnboardingPage.tsx"),
    /<WorkspaceModule className="max-w-/u,
  );
  assert.doesNotMatch(
    read("components/rehearsals/RehearsalWrapUp.tsx"),
    /mx-auto max-w-3xl space-y-5/u,
  );
});

check("Ensemble settings stays inside the Admin workspace", () => {
  assert.match(
    requestPathname,
    /\\\/\(\?:admin\|settings\)\(\?:\\\/\|\$\)/u,
  );
  assert.match(
    adminNavigation,
    /ensembleScopedActiveSegments: \["settings"\][^\n]+labelKey: "ensembles"/u,
  );
});

console.log(`${checkCount} local UI bugfix regression checks passed`);
