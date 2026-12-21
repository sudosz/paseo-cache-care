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
const actionFilters: Array<{ key: ActionFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "safe", label: "Safe" },
  { key: "call", label: "Your call" },
  { key: "inspect", label: "Inspection" },
];
const sortOptions: Array<{ key: SortKey; label: string; defaultDesc: boolean }> = [
  { key: "size", label: "Size", defaultDesc: true },
  { key: "name", label: "Name", defaultDesc: false },
  { key: "layer", label: "Layer", defaultDesc: false },
];
const statusLabel = (e: Entry) => (!e.cleanable ? "Inspection" : e.optional ? "Your call" : "Safe");
function hatchStripes(count: number, color: string, background: string) {
  return Array.from({ length: count }, (_, index) => (
    <View key={index} style={{ flex: 1, backgroundColor: index % 2 === 0 ? color : background }} />
  ));
}
const chartLayers = ["Build", "Downloads", "Temporary", "System", "Containers", "Environments", "Android"];
const layerShades: Record<string, number> = {
  Build: 0.85,
  Downloads: 0.74,
  Temporary: 0.63,
  System: 0.52,
  Containers: 0.41,
  Environments: 0.31,
  Android: 0.22,
};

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
  const [showFilters, setShowFilters] = useState(false);
  const [activeSegment, setActiveSegment] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>("size");
  const [sortDesc, setSortDesc] = useState(true);
  const [confirm, setConfirm] = useState(false);
  const [detail, setDetail] = useState<Entry | null>(null);
  const c = theme.colors;
  const text = { color: c.foreground };
  const muted = { color: c.foregroundMuted, fontSize: 12 };
  const border = c.foregroundMuted + "30";
  const softBg = c.foregroundMuted + "14";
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
  const usedPct = disk && disk.total > 0 ? Math.round((disk.used / disk.total) * 100) : 0;
  const lowDisk = !!disk && disk.total > 0 && (disk.free < 10 * 1024 ** 3 || usedPct >= 90);
  const layerSegments = chartLayers
    .map(name => ({
      name,
      opacity: layerShades[name] ?? 0.5,
      bytes: entries.filter(e => e.cleanable && e.layer === name).reduce((n, e) => n + (e.bytes ?? 0), 0),
    }))
    .filter(segment => segment.bytes > 0);
  const otherUsed = disk ? Math.max(0, disk.used - layerSegments.reduce((n, segment) => n + segment.bytes, 0)) : 0;
  const barSegments = disk
    ? [
        ...layerSegments.map(segment => ({
          key: segment.name,
          label: segment.name,
          bytes: segment.bytes,
          color: c.foreground,
          opacity: segment.opacity,
          striped: false,
          note: `${segment.name} cache layer`,
        })),
        ...(otherUsed > 0
          ? [
              {
                key: "other",
                label: "Other used",
                bytes: otherUsed,
                color: c.foregroundMuted,
                opacity: 0.18,
                striped: false,
                note: "Used space outside measured caches",
              },
            ]
          : []),
        ...(disk.free > 0
          ? [
              {
                key: "free",
                label: "Free",
                bytes: disk.free,
                color: c.foreground,
                opacity: 1,
                striped: true,
                note: "Available space",
              },
            ]
          : []),
      ]
    : [];
  const activeInfo = activeSegment ? barSegments.find(segment => segment.key === activeSegment) : undefined;
  const working = inspect.isPending || cleanup.isPending;
  const filterCount = [layer !== "All", actionFilter !== "all", selectedOnly, showUnavailable].filter(Boolean).length;
  const hasFilters = filterCount > 0 || !!query.trim();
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
          paddingHorizontal: 12,
          paddingVertical: 8,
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
            fontSize: 12,
          }}
        >
          {label}
        </Text>
      </Pressable>
    );
  }
  function pill(label: string, action: () => void, active = false, disabled = false) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: active, disabled }}
        disabled={disabled}
        onPress={action}
        style={{
          paddingHorizontal: 10,
          paddingVertical: 5,
          borderRadius: 999,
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
            fontSize: 12,
          }}
        >
          {label}
        </Text>
      </Pressable>
    );
  }
  function sortMark(key: SortKey) {
    return sortKey === key ? (sortDesc ? " ↓" : " ↑") : "";
  }
  function checkbox(checked: boolean, onPress: () => void, label: string, disabled = false) {
    return (
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={label}
        accessibilityState={{ checked, disabled }}
        disabled={disabled}
        onPress={onPress}
        style={{
          width: 22,
          height: 22,
          borderRadius: 5,
          borderWidth: 1,
          borderColor: c.foregroundMuted,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: checked ? c.accent : c.surface0,
        }}
      >
        <Text style={{ color: checked ? c.accentForeground : c.foreground, fontSize: 12 }}>
          {checked ? "✓" : ""}
        </Text>
      </Pressable>
    );
  }
  function statusPill(e: Entry) {
    const safe = e.cleanable && !e.optional;
    return (
      <View
        style={{
          alignSelf: "flex-start",
          paddingHorizontal: 8,
          paddingVertical: 3,
          borderRadius: 999,
          borderWidth: 1,
          borderColor: safe ? c.accent : border,
          backgroundColor: safe ? c.accent + "1F" : softBg,
        }}
      >
        <Text style={{ color: c.foreground, fontSize: 11, fontWeight: "600" }}>{statusLabel(e)}</Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.surface0 }}
      contentContainerStyle={{ padding: layout.compact ? 14 : 22, gap: 16 }}
    >
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <View style={{ gap: 3 }}>
          <Text style={{ ...text, fontSize: 24, fontWeight: "700" }}>Cache Care</Text>
          <Text style={muted}>Scan, review, and clean build leftovers.</Text>
        </View>
        {button(inspect.isPending ? "Scanning host…" : "Scan host", () => inspect.mutate({}), true, working)}
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", borderWidth: 1, borderColor: border, borderRadius: 10 }}>
        {[
          ["MEASURED", inspect.data ? `${size(measuredTotal)}${unmeasuredPaths ? ` + ${unmeasuredPaths} n/a` : ""}` : "—"],
          ["FREE DISK", disk ? size(disk.free) : "—"],
          ["ADAPTERS", inspect.data ? `${entries.filter(e => e.available).length} available` : "Not scanned"],
          ["SELECTED", `${selected.length} actions`],
        ].map(([label, value]) => (
          <View key={label} style={{ flex: 1, minWidth: 130, padding: 13, gap: 4 }}>
            <Text style={{ ...muted, letterSpacing: 0.8, fontSize: 11 }}>{label}</Text>
            <Text style={{ ...text, fontSize: 18, fontWeight: "600" }}>{value}</Text>
          </View>
        ))}
      </View>

      {disk && disk.total > 0 && (
        <View style={{ borderWidth: 1, borderColor: border, borderRadius: 10, padding: 12, gap: 9 }}>
          <View
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={`Disk usage: ${size(disk.used)} used, ${size(disk.free)} free of ${size(disk.total)}`}
            accessibilityValue={{ min: 0, max: Math.round(disk.total), now: Math.round(disk.used), text: `${usedPct}% used, ${size(disk.free)} free` }}
            style={{ flexDirection: "row", height: 10, borderRadius: 999, overflow: "hidden", backgroundColor: border, gap: 1 }}
          >
            {barSegments.map(segment => {
              const dimmed = activeSegment !== null && activeSegment !== segment.key;
              return (
                <Pressable
                  key={segment.key}
                  accessibilityRole="button"
                  accessibilityLabel={`${segment.label}: ${size(segment.bytes)}`}
                  onPress={() => setActiveSegment(activeSegment === segment.key ? null : segment.key)}
                  onHoverIn={() => setActiveSegment(segment.key)}
                  onHoverOut={() => setActiveSegment(current => (current === segment.key ? null : current))}
                  onFocus={() => setActiveSegment(segment.key)}
                  onBlur={() => setActiveSegment(current => (current === segment.key ? null : current))}
                  style={{
                    flex: Math.max(segment.bytes, 0.0001),
                    flexDirection: "row",
                    backgroundColor: segment.striped ? c.surface0 : segment.color,
                    opacity: segment.striped ? (dimmed ? 0.45 : 1) : dimmed ? segment.opacity * 0.35 : segment.opacity,
                  }}
                >
                  {segment.striped ? hatchStripes(18, c.foreground, c.surface0) : null}
                </Pressable>
              );
            })}
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            {barSegments.map(segment => {
              const dimmed = activeSegment !== null && activeSegment !== segment.key;
              return (
                <Pressable
                  key={segment.key}
                  accessibilityRole="button"
                  accessibilityLabel={`${segment.label}: ${size(segment.bytes)}`}
                  onPress={() => setActiveSegment(activeSegment === segment.key ? null : segment.key)}
                  onHoverIn={() => setActiveSegment(segment.key)}
                  onHoverOut={() => setActiveSegment(current => (current === segment.key ? null : current))}
                  onFocus={() => setActiveSegment(segment.key)}
                  onBlur={() => setActiveSegment(current => (current === segment.key ? null : current))}
                  style={{ flexDirection: "row", alignItems: "center", gap: 5, opacity: dimmed ? 0.5 : 1 }}
                >
                  {segment.striped ? (
                    <View style={{ width: 14, height: 8, borderRadius: 2, overflow: "hidden", flexDirection: "row", borderWidth: 1, borderColor: border }}>
                      {hatchStripes(5, c.foreground, c.surface0)}
                    </View>
                  ) : (
                    <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: segment.color, opacity: segment.opacity }} />
                  )}
                  <Text style={muted}>{segment.label} {size(segment.bytes)}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={muted}>
            {activeInfo
              ? `${activeInfo.label}: ${size(activeInfo.bytes)} · ${((activeInfo.bytes / disk.total) * 100).toFixed(1)}% of disk · ${activeInfo.note}`
              : "Hover or tap a segment for details."}
          </Text>
          <Text style={muted}>{size(disk.used)} used · {size(disk.free)} free of {size(disk.total)} ({usedPct}% used)</Text>
        </View>
      )}

      {lowDisk && (
        <View style={{ borderWidth: 1, borderColor: border, borderRadius: 10, padding: 12, gap: 6 }}>
          <Text style={{ ...text, fontWeight: "600" }}>Low disk: {usedPct}% used · {size(disk!.free)} free of {size(disk!.total)}</Text>
          <Text style={muted}>Review before cleaning; nothing is deleted until you confirm.</Text>
          {inspect.data && selectable.some(e => !e.optional && !selected.includes(e.id)) && button("Select safe caches", () => selectVisible(true), false, working)}
        </View>
      )}

      {(inspect.error || cleanup.error) && (
        <Text accessibilityRole="alert" style={text}>{inspect.error?.message ?? cleanup.error?.message}</Text>
      )}

      <View style={{ flexDirection: layout.compact ? "column" : "row", alignItems: "flex-start", gap: 16 }}>
        <View style={{ flex: 1, alignSelf: "stretch", borderWidth: 1, borderColor: border, borderRadius: 10, overflow: "hidden" }}>
          <View style={{ padding: 14, gap: 10, borderBottomWidth: 1, borderColor: border }}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
              <View style={{ flex: 1, minWidth: layout.compact ? "100%" : 180, gap: 2 }}>
                <Text style={{ ...text, fontSize: 16, fontWeight: "600" }}>Cache locations</Text>
                <Text style={muted}>
                  {inspect.data ? `${visible.length} of ${entries.length} shown · ${selectable.length} selectable` : "Scan the host to see cache locations."}
                </Text>
              </View>
              {inspect.data && (
                <>
                  <TextInput
                    accessibilityLabel="Search caches"
                    placeholder="Search caches…"
                    placeholderTextColor={c.foregroundMuted}
                    value={query}
                    onChangeText={setQuery}
                    style={{
                      ...text,
                      width: layout.compact ? "100%" : 220,
                      borderWidth: 1,
                      borderColor: border,
                      borderRadius: 8,
                      paddingHorizontal: 10,
                      paddingVertical: 7,
                      fontSize: 13,
                    }}
                  />
                  {button(`Filters${filterCount ? ` (${filterCount})` : ""}`, () => setShowFilters(!showFilters), showFilters)}
                  {hasFilters && button("Clear", clearFilters)}
                </>
              )}
            </View>

            {inspect.data && (
              <>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View style={{ flexDirection: "row", gap: 6 }}>
                    {layers.map(value => (
                      <View key={value}>
                        {pill(`${value}${layerCount(value) ? ` (${layerCount(value)})` : ""}`, () => setLayer(value), layer === value)}
                      </View>
                    ))}
                  </View>
                </ScrollView>

                {showFilters && (
                  <View style={{ gap: 8, paddingTop: 8, borderTopWidth: 1, borderColor: border }}>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                      <Text style={muted}>Type</Text>
                      {actionFilters.map(option => (
                        <View key={option.key}>
                          {pill(option.label, () => setActionFilter(option.key), actionFilter === option.key)}
                        </View>
                      ))}
                    </View>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                      {pill("Show unavailable", () => setShowUnavailable(!showUnavailable), showUnavailable)}
                      {pill("Selected only", () => setSelectedOnly(!selectedOnly), selectedOnly, !selected.length)}
                    </View>
                  </View>
                )}

                <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                  {button("Select safe", () => selectVisible(true), false, working || !selectable.some(e => !e.optional && !selected.includes(e.id)))}
                  {button("Clear selection", () => { setSelected([]); setConfirm(false); }, false, working || !selected.length)}
                  <Text style={{ ...muted, flex: 1, minWidth: 150 }}>
                    {visibleSelected} of {selectable.length} visible selected
                    {hiddenSelected ? ` · ${hiddenSelected} hidden selected` : ""}
                    {selectedOnly ? " · showing selected only" : ""}.
                  </Text>
                </View>
              </>
            )}
          </View>

          {!inspect.data && (
            <View style={{ padding: 28, gap: 10 }}>
              <Text style={{ ...text, fontSize: 17, fontWeight: "600" }}>Start with a scan</Text>
              <Text style={muted}>Discover available tools and measure known cache locations. Nothing is deleted during scanning.</Text>
              <Text style={muted}>Downloads · Build · Temporary · Containers · System packages</Text>
            </View>
          )}

          {inspect.data && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: softBg }}>
              {checkbox(
                allVisibleSelected,
                () => (allVisibleSelected ? clearVisible() : selectVisible()),
                allVisibleSelected ? "Deselect all visible" : "Select all visible",
                working || !selectable.length,
              )}
              <Pressable accessibilityRole="button" accessibilityLabel="Sort by name" onPress={() => chooseSort("name")} style={{ flex: 1 }}>
                <Text style={{ ...muted, fontWeight: "600" }}>Name{sortMark("name")}</Text>
              </Pressable>
              {!layout.compact && (
                <Pressable accessibilityRole="button" accessibilityLabel="Sort by layer" onPress={() => chooseSort("layer")} style={{ width: 118 }}>
                  <Text style={{ ...muted, fontWeight: "600" }}>Layer{sortMark("layer")}</Text>
                </Pressable>
              )}
              {!layout.compact && <Text style={{ ...muted, width: 104, fontWeight: "600" }}>Status</Text>}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Sort by size"
                onPress={() => chooseSort("size")}
                style={{ width: 92, alignItems: "flex-end" }}
              >
                <Text style={{ ...muted, fontWeight: "600" }}>Size{sortMark("size")}</Text>
              </Pressable>
            </View>
          )}

          {inspect.data && !visible.length && (
            <View style={{ padding: 22, gap: 10 }}>
              <Text style={muted}>No matching cache locations.</Text>
              {hasFilters && button("Clear filters", clearFilters)}
            </View>
          )}

          {visible.map(e => (
            <View
              key={e.id}
              style={{
                flexDirection: "row",
                gap: 10,
                paddingHorizontal: 14,
                paddingVertical: 11,
                borderTopWidth: 1,
                borderColor: border,
                alignItems: "center",
                opacity: e.available ? 1 : 0.58,
              }}
            >
              {checkbox(selected.includes(e.id), () => toggle(e), `Select ${e.name}`, !e.cleanable || working)}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Details for ${e.name}`}
                onPress={() => setDetail(e)}
                style={{ flex: 1, gap: 3, minWidth: 0 }}
              >
                <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 7 }}>
                  <Text style={{ ...text, fontWeight: "600" }}>{e.name}</Text>
                  {layout.compact && statusPill(e)}
                </View>
                <Text numberOfLines={1} style={muted}>{e.path ?? e.description}</Text>
                {layout.compact && <Text style={{ ...muted, fontSize: 11 }}>{e.layer} · {e.reason}</Text>}
              </Pressable>
              {!layout.compact && (
                <Text numberOfLines={1} style={{ ...muted, width: 118 }}>{e.layer}</Text>
              )}
              {!layout.compact && (
                <View style={{ width: 104 }}>{statusPill(e)}</View>
              )}
              <View style={{ width: 92, alignItems: "flex-end" }}>
                <Text style={{ ...text, fontSize: 12, fontWeight: "600" }}>{sizeLabel(e)}</Text>
              </View>
            </View>
          ))}
        </View>

        <View style={{ width: layout.compact ? "100%" : 300, gap: 14 }}>
          <View style={{ padding: 16, gap: 12, borderWidth: 1, borderColor: border, borderRadius: 10 }}>
            <Text style={{ ...text, fontSize: 16, fontWeight: "600" }}>Cleanup plan</Text>
            <Text style={{ ...text, fontSize: 26, fontWeight: "600" }}>
              {size(picked.reduce((n, e) => n + (e.bytes ?? 0), 0))}
            </Text>
            <Text style={muted}>Measured selection. Native-command actions may reclaim additional space.</Text>
            {pickedOptional > 0 && (
              <Text style={text}>{pickedOptional} optional action{pickedOptional === 1 ? "" : "s"} selected — review first.</Text>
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
                  style={{ paddingHorizontal: 6, paddingVertical: 3 }}
                >
                  <Text style={muted}>Remove</Text>
                </Pressable>
              </View>
            ))}
            {selected.length > 40 && <Text style={text}>Maximum 40 actions per run. Deselect some actions first.</Text>}
            {confirm && (
              <Text style={text}>
                Run these {selected.length} actions? Deleted caches must be rebuilt. Keep agents and builds idle.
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
            <View style={{ padding: 16, gap: 8, borderWidth: 1, borderColor: border, borderRadius: 10 }}>
              <Text style={{ ...text, fontSize: 15, fontWeight: "600" }}>Largest under /workspace</Text>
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
            <View style={{ padding: 16, gap: 10, borderWidth: 1, borderColor: border, borderRadius: 10 }}>
              <Text style={{ ...text, fontWeight: "600" }}>{detail.name}</Text>
              <Text style={muted}>{detail.description}</Text>
              {detail.path && <Text selectable style={muted}>{detail.path}</Text>}
              <Text style={muted}>{detail.layer} · {statusLabel(detail)} · {detail.reason}</Text>
              {button("Close details", () => setDetail(null))}
            </View>
          )}

          {cleanup.data && (
            <View style={{ padding: 16, gap: 10, borderWidth: 1, borderColor: border, borderRadius: 10 }}>
              <Text style={{ ...text, fontWeight: "600" }}>
                Last run · {cleanup.data.results.filter(r => r.ok).length} completed · {cleanup.data.results.filter(r => !r.ok).length} skipped/failed
              </Text>
              {cleanup.data.results.map(r => (
                <View key={r.id}>
                  <Text style={text}>{r.ok ? "✓" : "!"} {entries.find(e => e.id === r.id)?.name ?? r.id}</Text>
                  <Text selectable style={muted}>{r.message}</Text>
                </View>
              ))}
              <Text style={muted}>Free-space change: {size(cleanup.data.reclaimedBytes)}.</Text>
            </View>
          )}
        </View>
      </View>
    </ScrollView>
  );
}
