export const ALARM_PREFIX = "tabstasis-idle-";

export function getAlarmName(tabId: number): string {
  return `${ALARM_PREFIX}${tabId}`;
}

export function getTabIdFromAlarmName(name: string): number | null {
  if (name.startsWith(ALARM_PREFIX)) {
    const id = parseInt(name.substring(ALARM_PREFIX.length), 10);
    return isNaN(id) ? null : id;
  }
  return null;
}
