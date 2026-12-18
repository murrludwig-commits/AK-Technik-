// Zentrale Datentypen von AK Technik Plan.
// Alle Daten liegen lokal in IndexedDB (siehe db.ts).

export type ID = string;

export const PHASES = [
  "vorbereitung",
  "planung",
  "aufbau",
  "durchfuehrung",
  "abbau",
  "nachbereitung",
] as const;
export type Phase = (typeof PHASES)[number];

export const PHASE_LABEL: Record<Phase, string> = {
  vorbereitung: "Vorbereitung",
  planung: "Planung",
  aufbau: "Aufbau",
  durchfuehrung: "Durchführung",
  abbau: "Abbau",
  nachbereitung: "Nachbereitung",
};

export type RecurrenceFreq = "none" | "daily" | "weekly" | "monthly" | "yearly";

export interface Reminder {
  id: ID;
  at: string; // ISO-Zeitpunkt
  text: string;
  kind: "event" | "task" | "deadline";
  done: boolean;
  notified?: boolean;
}

export interface EventItem {
  id: ID;
  name: string;
  description: string;
  date: string; // YYYY-MM-DD
  endDate?: string; // für mehrtägige Veranstaltungen
  start: string; // HH:MM
  end: string; // HH:MM
  location: string;
  lat?: number;
  lng?: number;
  categoryId?: ID;
  phase: Phase;
  responsible: string[];
  equipment: string[];
  customFields: Record<string, string>;
  imageIds: ID[]; // Verweise auf Dateien
  documentIds: ID[];
  linkedEventIds: ID[];
  reminders: Reminder[];
  recurrence: { freq: RecurrenceFreq; interval: number; until?: string };
  archived: boolean;
  favorite: boolean;
  deletedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Category {
  id: ID;
  name: string;
  color: string;
  scope: "event" | "file";
}

export interface CustomFieldDef {
  id: ID;
  label: string;
  type: "text" | "number" | "date" | "checkbox" | "select";
  options?: string[];
}

// ---------------- Plakatdesigner ----------------

export type PosterElementType = "text" | "image" | "shape" | "icon" | "qr" | "table" | "info";

export interface Fill {
  type: "solid" | "linear" | "radial";
  color: string;
  color2?: string;
  angle?: number;
}

export interface PosterElement {
  id: ID;
  type: PosterElementType;
  name: string;
  x: number; // mm
  y: number;
  w: number;
  h: number;
  rotation: number; // Grad
  opacity: number;
  hidden?: boolean;
  locked?: boolean;
  groupId?: ID;
  // Text / Info
  text?: string;
  fontFamily?: string;
  fontSize?: number; // pt-ähnlich, in mm*… siehe Renderer
  fontWeight?: number;
  italic?: boolean;
  align?: "left" | "center" | "right";
  color?: string;
  lineHeight?: number;
  label?: string; // Info-Feld Beschriftung
  // Form
  shape?: "rect" | "ellipse" | "triangle" | "line" | "star" | "diamond";
  fill?: Fill;
  stroke?: string;
  strokeWidth?: number;
  radius?: number;
  // Bild / Logo
  src?: string; // DataURL
  fit?: "cover" | "contain";
  // Icon
  icon?: string;
  // QR
  qrValue?: string;
  qrSvg?: string; // vorberechneter SVG-Pfad
  // Tabelle
  rows?: string[][];
  headerFill?: string;
}

export interface PosterFormat {
  id: string;
  label: string;
  w: number; // mm
  h: number;
  digital?: boolean;
}

export interface Poster {
  id: ID;
  name: string;
  eventId?: ID;
  formatId: string;
  width: number; // mm
  height: number;
  background: Fill & { image?: string };
  elements: PosterElement[];
  guides: { axis: "x" | "y"; pos: number }[];
  bleed: number; // Beschnitt in mm (Druck)
  thumbnail?: string;
  favorite: boolean;
  deletedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CustomFont {
  id: ID;
  family: string;
  data: Blob;
}

// ---------------- Grundriss / 3D ----------------

export type Unit = "m" | "cm" | "mm";

export interface Wall {
  id: ID;
  x1: number; // cm
  y1: number;
  x2: number;
  y2: number;
  thickness: number;
  height: number;
  color: string;
  layerId: ID;
  estimated?: boolean;
}

export interface Room {
  id: ID;
  name: string;
  x: number;
  y: number;
  w: number;
  d: number;
  color: string;
  layerId: ID;
  estimated?: boolean;
}

export type Shape3D =
  | "box"
  | "cylinder"
  | "stage"
  | "speaker"
  | "truss"
  | "light"
  | "chair"
  | "table"
  | "roundtable"
  | "screen"
  | "door"
  | "window"
  | "person"
  | "plant"
  | "stand";

export interface PlanObject {
  id: ID;
  libId?: string;
  name: string;
  category: string;
  shape: Shape3D;
  x: number; // Mittelpunkt, cm
  y: number;
  z: number; // Höhe über Boden
  w: number; // Breite (x)
  d: number; // Tiefe (y)
  h: number; // Höhe
  rotation: number; // Grad, um senkrechte Achse
  color: string;
  layerId: ID;
  groupId?: ID;
  locked?: boolean;
  estimated?: boolean; // Maße von KI geschätzt
  confidence?: number;
  notes?: string;
}

export interface PlanLayer {
  id: ID;
  name: string;
  visible: boolean;
  locked: boolean;
}

export interface FloorPlan {
  id: ID;
  name: string;
  eventId?: ID;
  unit: Unit;
  width: number; // Grundfläche cm
  depth: number;
  gridSize: number; // cm
  walls: Wall[];
  rooms: Room[];
  objects: PlanObject[];
  layers: PlanLayer[];
  guides: { axis: "x" | "y"; pos: number }[];
  backgroundImage?: string; // Vorlage (Foto/PDF-Seite) als DataURL
  backgroundOpacity?: number;
  backgroundScale?: number; // cm pro Pixel
  aiNotes?: string;
  thumbnail?: string;
  favorite: boolean;
  deletedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LibraryItem {
  id: string;
  name: string;
  category: string;
  shape: Shape3D;
  w: number;
  d: number;
  h: number;
  z?: number;
  color: string;
  custom?: boolean;
}

// ---------------- Dateien ----------------

export interface Folder {
  id: ID;
  name: string;
  parentId: ID | null;
}

export interface FileItem {
  id: ID;
  name: string;
  mime: string;
  size: number;
  folderId: ID | null;
  categoryId?: ID;
  tags: string[];
  eventIds: ID[];
  blob: Blob;
  text?: string; // extrahierter Text für Suche/KI
  summary?: string;
  version: number;
  favorite: boolean;
  deletedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FileVersion {
  id: ID;
  fileId: ID;
  version: number;
  name: string;
  blob: Blob;
  createdAt: string;
  note: string;
}

// ---------------- System ----------------

export interface HistoryEntry {
  id: ID;
  at: string;
  entity: "event" | "poster" | "floorplan" | "file" | "folder" | "category" | "settings" | "backup";
  entityId: ID;
  action: "create" | "update" | "delete" | "restore" | "archive" | "unarchive" | "import";
  label: string;
  source: "user" | "ai" | "system";
  before?: unknown;
  after?: unknown;
  undone?: boolean;
  important?: boolean;
}

export type NotificationType = "event" | "task" | "change" | "ai" | "backup" | "error" | "deadline";

export const NOTIFICATION_LABEL: Record<NotificationType, string> = {
  event: "Veranstaltungs-Erinnerungen",
  task: "Aufgaben-Erinnerungen",
  change: "Änderungen an Veranstaltungen",
  ai: "KI-Hinweise",
  backup: "Backup-Meldungen",
  error: "Fehler und Warnungen",
  deadline: "Wichtige Fristen",
};

export interface AppNotification {
  id: ID;
  at: string;
  type: NotificationType;
  title: string;
  body: string;
  link?: string;
  read: boolean;
}

export interface BackupRecord {
  id: ID;
  at: string;
  kind: "daily" | "weekly" | "manual" | "pre-change" | "close";
  label: string;
  size: number;
  encrypted: boolean;
  checksum: string;
  data: Blob;
  verified?: "ok" | "corrupt";
  verifiedAt?: string;
}

export interface RecentEntry {
  type: "event" | "poster" | "floorplan" | "file";
  id: ID;
  at: string;
}
