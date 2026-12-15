export interface App {
  id?: string;
  slug: string;
  name: string;
  name_lower: string;
  search_terms: string[];
  package_name: string;
  short_description?: string;
  description?: string;
  category: string;
  type?: 'app' | 'game'; // distinguishes regular apps from games
  developer?: string;
  version_name?: string;
  version_code?: number;
  min_sdk?: number;
  size_bytes: number;
  apk_key: string;
  icon_key?: string;
  feature_key?: string; // wide "feature graphic" shown in editors-choice carousel
  // Ratings (real, computed from user votes)
  stars: number;          // total number of ratings (kept in sync with rating_count)
  rating_sum?: number;    // sum of all 1–5 star ratings
  rating_count?: number;  // number of ratings received
  rating?: number;        // denormalized average rating (0–5) for sorting/display
  downloads: number;
  created_at: number;
  updated_at: number;
}

export interface Screenshot {
  id?: string;
  app_id: string;
  r2_key: string;
  position: number;
  created_at: number;
}

export interface AppVideo {
  id: string;
  app_id: string;
  video_id: string;
  kind: 'video' | 'short';
  url: string;
  title: string;
  thumb_key: string | null;        // optional custom thumbnail in R2 (vthumb/)
  position: number;
  created_at: number;
}

export interface Category {
  slug: string;
  name: string;
  icon: string;
  position: number;
  /** Browsing shelf this category belongs to (see CATEGORY_GROUPS). */
  group?: string;
  count?: number;
}

// ---- Category groups ----
// The storefront renders ONE continuous grid (owner: «متتالية وبدون فواصل»); the
// shelves exist only to keep the dashboard readable.
//
// The taxonomy below is the owner's own list, verbatim and in his order
// («ضع هذه»): 32 app categories and 17 game categories, the Play Store set.
export interface CategoryGroup { slug: string; name: string; type: 'app' | 'game'; position: number; }

export const APP_CATEGORY_GROUPS: CategoryGroup[] = [
  { slug: 'a_create', name: 'الإبداع والتصميم', type: 'app', position: 1 },
  { slug: 'a_work',   name: 'العمل والإنتاجية',  type: 'app', position: 2 },
  { slug: 'a_fun',    name: 'الترفيه والوسائط',  type: 'app', position: 3 },
  { slug: 'a_life',   name: 'الحياة اليومية',    type: 'app', position: 4 },
  { slug: 'a_learn',  name: 'التعليم والمراجع',  type: 'app', position: 5 },
];

export const GAME_CATEGORY_GROUPS: CategoryGroup[] = [
  { slug: 'g_act',    name: 'الحركة والمغامرة',    type: 'game', position: 1 },
  { slug: 'g_think',  name: 'الألغاز والذكاء',     type: 'game', position: 2 },
  { slug: 'g_sport',  name: 'الرياضة والسباق',     type: 'game', position: 3 },
  { slug: 'g_build',  name: 'الاستراتيجية والبناء', type: 'game', position: 4 },
  { slug: 'g_family', name: 'العائلية والكاجوال',  type: 'game', position: 5 },
];

export const CATEGORY_GROUPS: CategoryGroup[] = [...APP_CATEGORY_GROUPS, ...GAME_CATEGORY_GROUPS];

// ---- App categories: the owner's 32, in his order ----
export const APP_CATEGORIES: Category[] = [
  { slug: 'art_design',    name: 'الفنون والتصميم',            icon: 'image',       group: 'a_create', position: 1 },
  { slug: 'auto',          name: 'السيارات والمركبات',          icon: 'truck',       group: 'a_life',   position: 2 },
  { slug: 'beauty',        name: 'الجمال',                     icon: 'sparkle',     group: 'a_life',   position: 3 },
  { slug: 'books',         name: 'الكتب والمراجع',             icon: 'book',        group: 'a_learn',  position: 4 },
  { slug: 'business',      name: 'الأعمال',                    icon: 'briefcase',   group: 'a_work',   position: 5 },
  { slug: 'comics',        name: 'القصص المصورة',              icon: 'bookMark',    group: 'a_fun',    position: 6 },
  { slug: 'communication', name: 'الاتصالات',                  icon: 'phone',       group: 'a_work',   position: 7 },
  { slug: 'dating',        name: 'المواعدة',                   icon: 'heart',       group: 'a_life',   position: 8 },
  { slug: 'education',     name: 'التعليم',                    icon: 'book',        group: 'a_learn',  position: 9 },
  { slug: 'entertainment', name: 'الترفيه',                    icon: 'play',        group: 'a_fun',    position: 10 },
  { slug: 'events',        name: 'الفعاليات',                  icon: 'calendar',    group: 'a_life',   position: 11 },
  { slug: 'finance',       name: 'المالية',                    icon: 'briefcase',   group: 'a_work',   position: 12 },
  { slug: 'food',          name: 'الطعام والشراب',             icon: 'coffee',      group: 'a_life',   position: 13 },
  { slug: 'health',        name: 'الصحة واللياقة البدنية',      icon: 'heart',       group: 'a_life',   position: 14 },
  { slug: 'home',          name: 'المنزل',                     icon: 'home',        group: 'a_life',   position: 15 },
  { slug: 'libraries_demo', name: 'المكتبات والنسخ التجريبية',  icon: 'database',    group: 'a_work',   position: 16 },
  { slug: 'lifestyle',     name: 'نمط الحياة',                 icon: 'sun',         group: 'a_life',   position: 17 },
  { slug: 'maps',          name: 'الخرائط والملاحة',            icon: 'compass',     group: 'a_life',   position: 18 },
  { slug: 'medical',       name: 'الطبية',                     icon: 'shieldCheck', group: 'a_life',   position: 19 },
  { slug: 'music',         name: 'الموسيقى والصوت',            icon: 'music',       group: 'a_fun',    position: 20 },
  { slug: 'news',          name: 'الأخبار والمجلات',            icon: 'newspaper',   group: 'a_learn',  position: 21 },
  { slug: 'parenting',     name: 'الأبوة والأمومة',            icon: 'users',       group: 'a_life',   position: 22 },
  { slug: 'personalization', name: 'التخصيص',                  icon: 'settings',    group: 'a_create', position: 23 },
  { slug: 'photography',   name: 'التصوير الفوتوغرافي',        icon: 'image',       group: 'a_create', position: 24 },
  { slug: 'productivity',  name: 'الإنتاجية',                  icon: 'clipboard',   group: 'a_work',   position: 25 },
  { slug: 'shopping',      name: 'التسوق',                     icon: 'cart',        group: 'a_life',   position: 26 },
  { slug: 'social',        name: 'التواصل الاجتماعي',          icon: 'message',     group: 'a_work',   position: 27 },
  { slug: 'sports',        name: 'الرياضة',                    icon: 'trophy',      group: 'a_life',   position: 28 },
  { slug: 'tools',         name: 'الأدوات',                    icon: 'wrench',      group: 'a_work',   position: 29 },
  { slug: 'travel',        name: 'السفر والمعلومات المحلية',    icon: 'compass',     group: 'a_life',   position: 30 },
  { slug: 'video',         name: 'مشغلات الفيديو والمحررات',    icon: 'film',        group: 'a_fun',    position: 31 },
  { slug: 'weather',       name: 'الطقس',                      icon: 'sun',         group: 'a_life',   position: 32 },
];

// ---- Game categories: the owner's 17, in his order ----
export const GAME_CATEGORIES: Category[] = [
  { slug: 'game_action',      name: 'الحركة',           icon: 'gamepad',   group: 'g_act',    position: 1 },
  { slug: 'game_adventure',   name: 'المغامرة',         icon: 'compass',   group: 'g_act',    position: 2 },
  { slug: 'game_arcade',      name: 'الأركيد',          icon: 'gamepad',   group: 'g_family', position: 3 },
  { slug: 'game_board',       name: 'الألعاب اللوحية',  icon: 'grid',      group: 'g_think',  position: 4 },
  { slug: 'game_card',        name: 'البطاقات',         icon: 'layers',    group: 'g_think',  position: 5 },
  { slug: 'game_casino',      name: 'الكازينو',         icon: 'gift',      group: 'g_think',  position: 6 },
  { slug: 'game_casual',      name: 'الألعاب غير الرسمية', icon: 'spark',   group: 'g_family', position: 7 },
  { slug: 'game_educational', name: 'التعليمية',        icon: 'book',      group: 'g_family', position: 8 },
  { slug: 'game_music',       name: 'الموسيقى',         icon: 'music',     group: 'g_family', position: 9 },
  { slug: 'game_puzzle',      name: 'الألغاز',          icon: 'grid',      group: 'g_think',  position: 10 },
  { slug: 'game_racing',      name: 'السباقات',         icon: 'truck',     group: 'g_sport',  position: 11 },
  { slug: 'game_rpg',         name: 'تقمص الأدوار',     icon: 'shield',    group: 'g_act',    position: 12 },
  { slug: 'game_simulation',  name: 'المحاكاة',         icon: 'globe',     group: 'g_build',  position: 13 },
  { slug: 'game_sports',      name: 'الرياضة',          icon: 'trophy',    group: 'g_sport',  position: 14 },
  { slug: 'game_strategy',    name: 'الاستراتيجية',     icon: 'layers',    group: 'g_build',  position: 15 },
  { slug: 'game_trivia',      name: 'الاختبارات',       icon: 'info',      group: 'g_think',  position: 16 },
  { slug: 'game_word',        name: 'الكلمات',          icon: 'edit',      group: 'g_think',  position: 17 },
];

/* Every slug the store has ever used for an app or a game → the category that
 * covers it now. Applied on save, on filter and on display, so a short taxonomy
 * costs nobody a lost app or a dead link. */
export const CATEGORY_ALIASES: Record<string, string> = {
  // ── apps ────────────────────────────────────────────────────────────────────
  notes: 'productivity', calendar_tasks: 'productivity',
  scanner: 'productivity', pdf: 'books', files: 'tools', backup: 'tools', cleaner: 'tools',
  battery: 'tools', automation: 'tools', remote: 'tools', keyboard: 'tools', browsers: 'tools',
  vpn: 'tools', security: 'tools', antivirus: 'tools', connectivity: 'tools', root: 'tools',
  emulator: 'tools', gaming_tools: 'tools', messaging: 'communication', email: 'communication',
  forums: 'social', media: 'entertainment', streaming: 'video',
  tv: 'video', radio: 'music', podcasts: 'music', camera: 'photography', wallpaper: 'personalization',
  art: 'art_design', kids: 'parenting', learn: 'education', learning: 'education',
  dictionaries: 'books', money: 'finance', banking: 'finance', fitness: 'health',
  lifestyle_apps: 'lifestyle', weather_forecast: 'weather', shopping_online: 'shopping',
  maps_navigation: 'maps', news_magazines: 'news', libraries: 'libraries_demo',
  demo: 'libraries_demo', video_editors: 'video', music_audio: 'music',
  // ── games ───────────────────────────────────────────────────────────────────
  game_fighting: 'game_action', game_shooter: 'game_action', game_sniper: 'game_action',
  game_battle_royale: 'game_action', game_tanks: 'game_action', game_zombie: 'game_action',
  game_ninja: 'game_action', game_superhero: 'game_action', game_robot: 'game_action',
  game_platform: 'game_arcade', game_runner: 'game_arcade', game_action_adventure: 'game_adventure',
  game_role_playing: 'game_rpg', game_story: 'game_adventure', game_horror: 'game_adventure',
  game_survival: 'game_adventure', game_sandbox: 'game_simulation', game_crafting: 'game_simulation',
  game_anime: 'game_rpg', game_fantasy: 'game_rpg', game_scifi: 'game_adventure',
  game_space: 'game_adventure', game_pirate: 'game_adventure', game_dungeon: 'game_rpg',
  game_detective: 'game_puzzle', game_brain: 'game_puzzle', game_hidden_object: 'game_puzzle',
  game_escape: 'game_puzzle', game_match3: 'game_puzzle', game_bubble: 'game_puzzle',
  game_mahjong: 'game_puzzle', game_sudoku: 'game_puzzle', game_memory: 'game_puzzle',
  game_merge: 'game_puzzle', game_solitaire: 'game_card', game_poker: 'game_card',
  game_football: 'game_sports', game_basketball: 'game_sports', game_volleyball: 'game_sports',
  game_tennis: 'game_sports', game_golf: 'game_sports', game_boxing: 'game_sports',
  game_archery: 'game_sports', game_hunting: 'game_sports', game_skate: 'game_sports',
  game_billiards: 'game_sports', game_driving: 'game_racing', game_motorbike: 'game_racing',
  game_offroad: 'game_racing', game_tower_defense: 'game_strategy', game_war: 'game_strategy',
  game_moba: 'game_strategy', game_medieval: 'game_strategy', game_farming: 'game_simulation',
  game_city: 'game_simulation', game_tycoon: 'game_simulation', game_flight: 'game_simulation',
  game_train: 'game_simulation', game_ship: 'game_simulation', game_hospital: 'game_simulation',
  game_cooking: 'game_simulation', game_parking: 'game_simulation', game_chess: 'game_board',
  game_domino: 'game_board', game_checkers: 'game_board', game_ludo: 'game_board',
  game_backgammon: 'game_board', game_crossword: 'game_word', game_letters: 'game_word',
  game_quiz: 'game_trivia', game_math: 'game_educational', game_family: 'game_casual',
  game_kids: 'game_educational', game_other: 'game_casual', game_clicker: 'game_casual',
  game_fishing: 'game_casual', game_fashion: 'game_casual', game_pet: 'game_casual',
  game_dinosaur: 'game_casual', game_gacha: 'game_casual', game_rhythm: 'game_music',
  game_piano: 'game_music', game_drawing: 'game_educational',
  calculator: 'tools',
  translator: 'tools',
  video_players: 'video',
  photo_editors: 'photography',
  podcast: 'music',
  ringtones: 'personalization',
  movies: 'entertainment',
  languages: 'education',
  study: 'education',
  dictionary: 'books',
  religion: 'lifestyle',
  quran: 'books',
  courses: 'education',
  crypto: 'finance',
  investing: 'finance',
  accounting: 'finance',
  jobs: 'business',
  deals: 'shopping',
  delivery: 'food',
  realestate: 'home',
  meditation: 'health',
  recipes: 'food',
  house_home: 'home',
  hotels: 'travel',
  taxis: 'travel',
  transport: 'maps',
  wallpapers: 'personalization',
  launchers: 'personalization',
  widgets: 'personalization',
  icons_packs: 'personalization',
  themes: 'personalization',
  system: 'tools',
  other: 'tools',
  prayer: 'lifestyle',
  qibla: 'lifestyle',
  hadith: 'lifestyle',
  screen_recorder: 'video',
  audio_editor: 'music',
  cloud_storage: 'tools',
  password: 'tools',
  wifi_tools: 'tools',
  qr: 'tools',
  game_roguelike: 'game_rpg',
  game_metroidvania: 'game_action',
  game_blocks: 'game_puzzle',
  game_2048: 'game_puzzle',
  game_idle: 'game_casual',
  game_pinball: 'game_arcade',
  game_darts: 'game_sports',
  game_cricket: 'game_sports',
  game_bowling: 'game_sports',
  game_bingo: 'game_casino',
  game_dice: 'game_casino',
  games: 'game_casual',
};

/** The slug a row should really live under, given what it was saved as. */
export function canonicalCategory(slug: string | null | undefined): string {
  const s = String(slug || '').trim();
  if (!s) return '';
  return CATEGORY_ALIASES[s] || s;
}

// Combined list (legacy compatibility) — 200 categories total.
export const DEFAULT_CATEGORIES: Category[] = [
  ...APP_CATEGORIES,
  ...GAME_CATEGORIES,
];
