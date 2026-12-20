type ModeCatalog = {
  listModes(provider: string, options: { cwd: string }): Promise<{
    modes?: Array<{ id: string }>;
    error?: string | null;
  }>;
};

/** Snapshot the source mode once at creation. A different provider has no inherited mode. */
export async function resolvePermissionMode(
  providers: ModeCatalog,
  source: { provider: string; cwd: string; currentModeId?: string | null },
  requested?: string,
): Promise<string | undefined> {
  if (!requested) return source.currentModeId || undefined;
  // Never silently replace a user-selected preset with the parent's permissions.
  const result = await providers.listModes(source.provider, { cwd: source.cwd }).catch(() => null);
  if (result?.error || !result?.modes?.some(mode => mode.id === requested)) {
    throw new Error("SIDECHAT_INVALID_MODE");
  }
  return requested;
}
