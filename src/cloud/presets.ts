/** Fertige Einträge verbreiteter Speicher-Anbieter. Adressen aus den Dokumentationen der Anbieter, geprüft am 24.12.2026. */
export interface CloudPreset {
  id: string; label: string
  /** Der erste Eintrag ist die Vorauswahl. */
  regions: { id: string; label: string; endpoint: string }[]
  /** Anleitung des Anbieters: Zugangsschlüssel erstellen */
  help?: string
  /** Der Anbieter verlangt beim Anlegen des Speicherbereichs den Standort. */
  constraint?: boolean
}
export const CLOUD_PRESETS: CloudPreset[] = [
  { id: 'hetzner', label: 'Hetzner', help: 'https://docs.hetzner.com/de/storage/object-storage/getting-started/generating-s3-keys/', regions: [
    { id: 'fsn1', label: 'Falkenstein', endpoint: 'https://fsn1.your-objectstorage.com' }, { id: 'nbg1', label: 'Nürnberg', endpoint: 'https://nbg1.your-objectstorage.com' }, { id: 'hel1', label: 'Helsinki', endpoint: 'https://hel1.your-objectstorage.com' }] },
  { id: 'ionos', label: 'IONOS', help: 'https://docs.ionos.com/cloud/backup-and-storage/ionos-object-storage/get-started/generate-key', regions: [
    { id: 'eu-central-3', label: 'Berlin', endpoint: 'https://s3.eu-central-3.ionoscloud.com' }, { id: 'eu-central-4', label: 'Frankfurt', endpoint: 'https://s3.eu-central-4.ionoscloud.com' }] },
  { id: 'ovh', label: 'OVHcloud', help: 'https://docs.ovhcloud.com/en/guides/storage-and-backup/object-storage/s3-identity-and-access-management', regions: [
    { id: 'de', label: 'Frankfurt', endpoint: 'https://s3.de.io.cloud.ovh.net' }, { id: 'gra', label: 'Gravelines', endpoint: 'https://s3.gra.io.cloud.ovh.net' }] },
  { id: 'aws', label: 'Amazon AWS', constraint: true, help: 'https://docs.aws.amazon.com/de_de/IAM/latest/UserGuide/id_credentials_access-keys.html', regions: [
    { id: 'eu-central-1', label: 'Frankfurt', endpoint: 'https://s3.eu-central-1.amazonaws.com' }] },
  { id: 'wasabi', label: 'Wasabi', help: 'https://docs.wasabi.com/docs/creating-a-new-access-key', regions: [
    { id: 'eu-central-2', label: 'Frankfurt', endpoint: 'https://s3.eu-central-2.wasabisys.com' }, { id: 'eu-central-1', label: 'Amsterdam', endpoint: 'https://s3.eu-central-1.wasabisys.com' }] },
]
/** Jeder andere S3-Speicher. Nur die Serveradresse wird eingetippt. */
export const OTHER = 'other'
/** Wer die ganze Anzeige des Anbieters kopiert, füllt damit beide Felder: Der kürzere Teil ist der Zugangsschlüssel. */
export const splitKeys = (s: string): [string, string] | null => {
  const l = [...new Set(s.match(/[A-Za-z0-9/+=_-]{16,}/g) ?? [])].sort((a, b) => a.length - b.length)
  return l.length === 2 && l[0].length < l[1].length ? [l[0], l[1]] : null
}
