import { useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useMutation } from "@tanstack/react-query";
import { useRpc, type PluginScreenProps } from "@getpaseo/plugin/client";
import { scan, clean, type Entry } from "../shared/contracts";
import { formatBytes } from "../shared/format";

const size = (n: number | null, native = false) => formatBytes(n, { native });
const sizeLabel = (e: Entry) => size(e.bytes, !e.path);
const layers = ["All", "Downloads", "Build", "Temporary", "System", "Containers", "Environments", "Android"];
type SortKey = "size" | "name" | "layer";
type ActionFilter = "all" | "safe" | "call" | "inspect";
const sortOptions: Array<{ key: SortKey; label: string; defaultDesc: boolean }> = [
  { key: "size", label: "Size", defaultDesc: true },
  { key: "name", label: "Name", defaultDesc: false },
  { key: "layer", label: "Layer", defaultDesc: false },
];
const actionFilters: Array<{ key: ActionFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "safe", label: "Safe" },
  { key: "call", label: "Your call" },
  { key: "inspect", label: "Inspection" },
];

export function Dashboard({ theme, layout }: PluginScreenProps) {
  const scanRpc = useRpc(scan);
  const cleanRpc = useRpc(clean);
  const inspect = useMutation({
    mutationFn: scanRpc,
    onSuccess: () => {
      setSelected([]);
      setConfirm(false);
    },
  });
  const cleanup = useMutation({
    mutationFn: cleanRpc,
    onSuccess: () => {
      setSelected([]);
      setConfirm(false);
      inspect.mutate({});
    },
  });
  const [selected, setSelected] = useState<string[]>([]);
  const [layer, setLayer] = useState("All");
  const [query, setQuery] = useState("");
  const [showUnavailable, setShowUnavailable] = useState(false);
  const [actionFilter, setActionFilter] = useState<ActionFilter>("all");
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>("size");
  const [sortDesc, setSortDesc] = useState(true);
  const [confirm, setConfirm] = useState(false);
  const [detail, setDetail] = useState<Entry | null>(null);
  const c = theme.colors;
  const text = { color: c.foreground };
  const muted = { color: c.foregroundMuted, fontSize: 12 };
  const border = c.foregroundMuted + "30";
  const entries = inspect.data?.entries ?? [];
  const search = query.trim().toLowerCase();
  const availableFilter = (e: Entry) => showUnavailable || e.available;
  const actionMatches = (e: Entry) => {
    if (actionFilter === "safe") return e.available && e.cleanable && !e.optional;
    if (actionFilter === "call") return e.available && e.cleanable && e.optional;
    if (actionFilter === "inspect") return e.available && !e.cleanable;
    return true;
  };
  const visibleBase = entries.filter(
    e =>
      availableFilter(e) &&
      (layer === "All" || e.layer === layer) &&
      actionMatches(e) &&
      (!selectedOnly || selected.includes(e.id)) &&
      `${e.name} ${e.path ?? ""} ${e.layer}`.toLowerCase().includes(search),
  );
  const visible = [...visibleBase].sort((a, b) => {
    let order = 0;
    if (sortKey === "size") order = (a.bytes ?? -1) - (b.bytes ?? -1);
    else if (sortKey === "name") order = a.name.localeCompare(b.name);
    else order = a.layer.localeCompare(b.layer) || a.name.localeCompare(b.name);
    if (order === 0) order = a.name.localeCompare(b.name);
    return sortDesc ? -order : order;
  });
  const picked = entries.filter(e => selected.includes(e.id));
  const selectable = visible.filter(e => e.cleanable);
  const visibleSelected = selectable.filter(e => selected.includes(e.id)).length;
  const hiddenSelected = selected.filter(id => !visible.some(e => e.id === id)).length;
  const allVisibleSelected = selectable.length > 0 && visibleSelected === selectable.length;
  const measuredTotal = entries.filter(e => e.cleanable).reduce((n, e) => n + (e.bytes ?? 0), 0);
  const unmeasuredPaths = entries.filter(e => e.cleanable && e.path && e.bytes === null).length;
  const disk = inspect.data?.disk;
  const lowDisk = !!disk && disk.total > 0 && disk.free < 10 * 1024 ** 3;
  const working = inspect.isPending || cleanup.isPending;
  const hasFilters = layer !== "All" || !!query.trim() || actionFilter !== "all" || selectedOnly || showUnavailable;
  const pickedOptional = picked.filter(e => e.optional).length;
  const layerCount = (name: string) =>
    entries.filter(e => availableFilter(e) && (name === "All" || e.layer === name)).length;

  function selectVisible(nonOptional = false) {
    if (working) return;
    setConfirm(false);
    setSelected(s => [
      ...new Set([...s, ...selectable.filter(e => !nonOptional || !e.optional).map(e => e.id)]),
    ]);
  }
  function clearVisible() {
    if (working) return;
    setConfirm(false);
    setSelected(s => s.filter(id => !selectable.some(e => e.id === id)));
  }
  function toggle(e: Entry) {
    if (!e.cleanable || working) return;
    setConfirm(false);
    setSelected(s => (s.includes(e.id) ? s.filter(id => id !== e.id) : [...s, e.id]));
  }
  function chooseSort(key: SortKey) {
    if (working) return;
    if (sortKey === key) {
      setSortDesc(value => !value);
      return;
    }
    setSortKey(key);
    setSortDesc(sortOptions.find(option => option.key === key)?.defaultDesc ?? false);
  }
  function clearFilters() {
    if (working) return;
    setLayer("All");
    setQuery("");
    setActionFilter("all");
    setSelectedOnly(false);
    setShowUnavailable(false);
  }
  function button(label: string, action: () => void, active = false, disabled = false) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: active, disabled }}
        disabled={disabled}
        onPress={action}
        style={{
          paddingHorizontal: 14,
          paddingVertical: 10,
          borderRadius: 7,
          borderWidth: 1,
          borderColor: active ? c.accent : border,
          backgroundColor: active ? c.accent : c.surface0,
          opacity: disabled ? 0.45 : 1,
        }}
      >
        <Text
          style={{
            color: active ? c.accentForeground : c.foreground,
            fontWeight: "600",
            fontSize: 13,
          }}
        >
          {label}
        </Text>
      </Pressable>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.surface0 }}
      contentContainerStyle={{ padding: layout.compact ? 16 : 24, gap: 20 }}
    >
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <View style={{ gap: 5 }}>
          <Text style={{ ...text, fontSize: 25, fontWeight: "700" }}>Cache Care</Text>
          <Text style={muted}>A little maintenance. More room to build.</Text>
        </View>
        {button(inspect.isPending ? "Scanning host…" : "Scan host", () => inspect.mutate({}), true, working)}
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", borderWidth: 1, borderColor: border, borderRadius: 10 }}>
        {[
          ["MEASURED CACHES", inspect.data ? `${size(measuredTotal)}${unmeasuredPaths ? ` + ${unmeasuredPaths} unmeasured` : ""}` : "—"],
          ["FREE DISK", disk ? size(disk.free) : "—"],
          ["AVAILABLE", inspect.data ? `${entries.filter(e => e.available).length} adapters` : "Not scanned"],
          ["SELECTED", `${selected.length} actions`],
        ].map(([label, value]) => (
          <View key={label} style={{ flex: 1, minWidth: 140, padding: 18, gap: 8 }}>
            <Text style={{ ...muted, letterSpacing: 1 }}>{label}</Text>
            <Text style={{ ...text, fontSize: 22, fontWeight: "600" }}>{value}</Text>
          </View>
        ))}
      </View>

      {disk && disk.total > 0 && (
        <View style={{ borderWidth: 1, borderColor: border, borderRadius: 10, padding: 14, gap: 8 }}>
          <View style={{ flexDirection: "row", height: 8, borderRadius: 999, overflow: "hidden", backgroundColor: border }}>
            <View style={{ flex: Math.max(disk.used, 0), backgroundColor: c.foregroundMuted, opacity: 0.55 }} />
            <View style={{ flex: Math.max(disk.free, 0.0001), backgroundColor: c.accent }} />
          </View>
          <Text style={muted}>Disk usage: {size(disk.used)} used · {size(disk.free)} free of {size(disk.total)}</Text>
        </View>
      )}

      {lowDisk && (
        <View style={{ borderWidth: 1, borderColor: border, borderRadius: 10, padding: 14, gap: 5 }}>
          <Text style={{ ...text, fontWeight: "600" }}>Low disk: {size(disk!.free)} free of {size(disk!.total)}</Text>
          <Text style={muted}>Scan and review before cleaning. Nothing is deleted until you confirm; in-use files are skipped where possible.</Text>
        </View>
      )}

      <View style={{ gap: 10, borderWidth: 1, borderColor: border, borderRadius: 10, padding: 14 }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <TextInput
            accessibilityLabel="Search caches"
            placeholder="Search tools, caches, layers, or paths"
            placeholderTextColor={c.foregroundMuted}
            value={query}
            onChangeText={setQuery}
            style={{ ...text, minWidth: 220, flex: 1, borderWidth: 1, borderColor: border, borderRadius: 7, padding: 10 }}
          />
          {button(showUnavailable ? "Hide unavailable" : "Show unavailable", () => setShowUnavailable(!showUnavailable), showUnavailable)}
          {button("Selected only", () => setSelectedOnly(!selectedOnly), selectedOnly, !selected.length)}
          {hasFilters && button("Clear filters", clearFilters)}
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <Text style={muted}>Type:</Text>
          {actionFilters.map(option => (
            <View key={option.key}>
              {button(option.label, () => setActionFilter(option.key), actionFilter === option.key)}
            </View>
          ))}
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <Text style={muted}>Sort:</Text>
          {sortOptions.map(option => (
            <View key={option.key}>
              {button(
                `${option.label} ${sortKey === option.key ? (sortDesc ? "↓" : "↑") : ""}`.trim(),
                () => chooseSort(option.key),
                sortKey === option.key,
              )}
            </View>
          ))}
        </View>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={{ flexDirection: "row", gap: 7 }}>
          {layers.map(value => (
            <View key={value}>
              {button(`${value}${inspect.data ? ` (${layerCount(value)})` : ""}`, () => setLayer(value), layer === value)}
            </View>
          ))}
        </View>
      </ScrollView>

      {(inspect.error || cleanup.error) && (
        <Text accessibilityRole="alert" style={text}>{inspect.error?.message ?? cleanup.error?.message}</Text>
      )}

      <View style={{ flexDirection: layout.compact ? "column" : "row", alignItems: "flex-start", gap: 20 }}>
        <View style={{ flex: 1, alignSelf: "stretch", borderWidth: 1, borderColor: border, borderRadius: 10, overflow: "hidden" }}>
          <View style={{ padding: 14, borderBottomWidth: 1, borderColor: border, gap: 12 }}>
            <Text style={{ ...text, fontWeight: "600" }}>
              {inspect.data ? `${visible.length} of ${entries.length} locations shown · ${selectable.length} selectable` : "Your host, neatly sorted"}
            </Text>
            {inspect.data && (
              <>
                <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                  {button(
                    allVisibleSelected ? "Deselect visible" : "Select all visible",
                    () => (allVisibleSelected ? clearVisible() : selectVisible()),
                    false,
                    working || !selectable.length,
                  )}
                  {button(
                    "Select non-optional",
                    () => selectVisible(true),
                    false,
                    working || !selectable.some(e => !e.optional && !selected.includes(e.id)),
                  )}
                  {button(
                    "Clear selection",
                    () => {
                      setSelected([]);
                      setConfirm(false);
                    },
                    false,
                    working || !selected.length,
                  )}
                </View>
                <Text accessibilityLiveRegion="polite" style={muted}>
                  {visibleSelected} of {selectable.length} available actions selected in this view
                  {hiddenSelected ? ` · ${hiddenSelected} selected outside this filter` : ""}. Select all includes optional actions.
                </Text>
              </>
            )}
          </View>
          {!inspect.data && (
            <View style={{ padding: 32, gap: 12 }}>
              <Text style={{ ...text, fontSize: 18, fontWeight: "600" }}>Start with a scan</Text>
              <Text style={muted}>Discover available tools and measure known cache locations. Nothing is deleted during scanning.</Text>
              <Text style={muted}>Downloads · Build · Temporary · Containers · System packages</Text>
            </View>
          )}
          {inspect.data && !visible.length && (
            <View style={{ padding: 24, gap: 10 }}>
              <Text style={muted}>No matching adapters. Try another filter or show unavailable tools.</Text>
              {hasFilters && button("Clear filters", clearFilters)}
            </View>
          )}
          {visible.map(e => (
            <View
              key={e.id}
              style={{
                flexDirection: "row",
                gap: 12,
                padding: 15,
                borderBottomWidth: 1,
                borderColor: border,
                alignItems: "center",
                opacity: e.available ? 1 : 0.6,
              }}
            >
              <Pressable
                accessibilityRole="checkbox"
                accessibilityLabel={`Select ${e.name}`}
                accessibilityState={{ checked: selected.includes(e.id), disabled: !e.cleanable }}
                disabled={!e.cleanable || working}
                onPress={() => toggle(e)}
                style={{
                  width: 25,
                  height: 25,
                  borderRadius: 5,
                  borderWidth: 1,
                  borderColor: c.foregroundMuted,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: selected.includes(e.id) ? c.accent : c.surface0,
                }}
              >
                <Text style={{ color: selected.includes(e.id) ? c.accentForeground : c.foreground }}>
                  {selected.includes(e.id) ? "✓" : ""}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Details for ${e.name}`}
                onPress={() => setDetail(e)}
                style={{ flex: 1, gap: 5 }}
              >
                <Text style={{ ...text, fontWeight: "600" }}>{e.name}</Text>
                <Text numberOfLines={1} style={muted}>{e.path ?? e.description}</Text>
                <Text style={muted}>
                  {e.layer} · {e.cleanable ? (e.optional ? "Your call" : "Safe") : "Inspection only"} · {e.reason}
                </Text>
              </Pressable>
              <View style={{ alignItems: "flex-end", gap: 4 }}>
                <Text style={{ ...text, fontSize: 12, fontWeight: "600" }}>{sizeLabel(e)}</Text>
                {e.cleanable && e.optional && <Text style={{ ...muted, fontSize: 11 }}>Optional</Text>}
              </View>
            </View>
          ))}
        </View>

        <View style={{ width: layout.compact ? "100%" : 300, gap: 16 }}>
          <View style={{ padding: 18, gap: 14, borderWidth: 1, borderColor: border, borderRadius: 10 }}>
            <Text style={{ ...text, fontSize: 16, fontWeight: "600" }}>Cleanup plan</Text>
            <Text style={{ ...text, fontSize: 28, fontWeight: "600" }}>
              {size(picked.reduce((n, e) => n + (e.bytes ?? 0), 0))}
            </Text>
            <Text style={muted}>
              Measured selection. Native-command actions may reclaim additional space; no estimate is invented.
            </Text>
            {pickedOptional > 0 && (
              <Text style={text}>{pickedOptional} optional action{pickedOptional === 1 ? "" : "s"} selected — review before confirming.</Text>
            )}
            {picked.map(e => (
              <View key={e.id} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Text style={{ ...text, flex: 1 }}>• {e.name}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${e.name} from selection`}
                  onPress={() => {
                    if (working) return;
                    setSelected(s => s.filter(id => id !== e.id));
                    setConfirm(false);
                  }}
                  style={{ paddingHorizontal: 8, paddingVertical: 4 }}
                >
                  <Text style={muted}>Remove</Text>
                </Pressable>
              </View>
            ))}
            {selected.length > 40 && (
              <Text style={text}>Maximum 40 actions per run. Deselect some actions before continuing.</Text>
            )}
            {confirm && (
              <Text style={text}>
                Run these {selected.length} actions? Deleted caches must be rebuilt or downloaded again. Keep agents and builds idle.
              </Text>
            )}
            {button(
              cleanup.isPending ? "Cleaning…" : confirm ? "Confirm cleanup" : "Review cleanup",
              () => {
                if (!confirm) setConfirm(true);
                else cleanup.mutate({ token: inspect.data!.token, ids: selected });
              },
              true,
              working || !selected.length || selected.length > 40,
            )}
            <Text style={muted}>No background polling. No automatic sudo. Scans expire after five minutes.</Text>
          </View>

          {inspect.data?.space?.length ? (
            <View style={{ padding: 18, gap: 10, borderWidth: 1, borderColor: border, borderRadius: 10 }}>
              <Text style={{ ...text, fontSize: 16, fontWeight: "600" }}>Largest under /workspace</Text>
              {inspect.data.space.map(item => (
                <View key={item.path} style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                  <Text numberOfLines={1} style={{ ...muted, flex: 1 }}>{item.path}</Text>
                  <Text style={muted}>{size(item.bytes)}</Text>
                </View>
              ))}
              <Text style={muted}>Read-only size map. No files are touched.</Text>
            </View>
          ) : null}

          {detail && (
            <View style={{ padding: 18, gap: 12, borderWidth: 1, borderColor: border, borderRadius: 10 }}>
              <Text style={{ ...text, fontWeight: "600" }}>{detail.name}</Text>
              <Text style={muted}>{detail.description}</Text>
              {detail.path && <Text selectable style={muted}>{detail.path}</Text>}
              <Text style={muted}>
                {detail.layer} · {detail.cleanable ? (detail.optional ? "Your call" : "Safe") : "Inspection only"} · {detail.reason}
              </Text>
              {button("Close details", () => setDetail(null))}
            </View>
          )}

          {cleanup.data && (
            <View style={{ padding: 18, gap: 12, borderWidth: 1, borderColor: border, borderRadius: 10 }}>
              <Text style={{ ...text, fontWeight: "600" }}>
                Last run · {cleanup.data.results.filter(r => r.ok).length} completed · {cleanup.data.results.filter(r => !r.ok).length} skipped or failed
              </Text>
              {cleanup.data.results.map(r => (
                <View key={r.id}>
                  <Text style={text}>{r.ok ? "✓" : "!"} {entries.find(e => e.id === r.id)?.name ?? r.id}</Text>
                  <Text selectable style={muted}>{r.message}</Text>
                </View>
              ))}
              <Text style={muted}>Free-space change: {size(cleanup.data.reclaimedBytes)}. Cache sizes refresh after each run.</Text>
            </View>
          )}
        </View>
      </View>
    </ScrollView>
  );
}
