/**
 * Eigene Statusnamen und Zusatzstatus (vom Owner festgelegt, gelten für alle).
 * Werden pro Anfrage mit dem Systemzustand geladen (getSystemState) und hier hinterlegt,
 * damit statusLabel()/taskStatusLabel() überall die eigenen Namen zeigen.
 */
export type StatusEntity = "order" | "task";
export interface CustomStatus {
  id: string;
  entity: StatusEntity;
  label: string;
  base: string;
  active: boolean;
}

let names = new Map<string, string>();
let customs = new Map<string, CustomStatus>();

export function applyStatusCatalog(labels: Record<string, string> | null | undefined, list: CustomStatus[] | null | undefined): void {
  names = new Map(Object.entries(labels ?? {}));
  customs = new Map((list ?? []).map((c) => [c.id, c]));
}

export function overrideLabel(entity: StatusEntity, status: string): string | undefined {
  return names.get(`${entity}:${status}`);
}

export function customStatus(id: string | null | undefined): CustomStatus | undefined {
  return id ? customs.get(id) : undefined;
}

export function customStatusesFor(entity: StatusEntity, onlyActive = true): CustomStatus[] {
  return [...customs.values()].filter((c) => c.entity === entity && (!onlyActive || c.active));
}
