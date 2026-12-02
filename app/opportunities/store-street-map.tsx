"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type * as Leaflet from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  cityKeyForMap,
  cityView,
  cityViewSource,
  mapPosition,
} from "../../lib/opportunities/store-map-helpers";
import { districtReference } from "../../lib/opportunities/national-district-views";
import { groupCityMarkers } from "../../lib/opportunities/store-map-clusters";
import type { LinleeStore } from "../../lib/opportunities/events-model";
import s from "./store-street-map.module.css";

type Props = {
  city: string;
  store?: LinleeStore | null;
  stores: LinleeStore[];
  onSelect: (id: string) => void;
  onCity?: (city: string) => void;
  district?: string;
  onDistrict?: (district: string) => void;
};
type Atlas = { L: typeof Leaflet; map: Leaflet.Map };

function labelMarker(pin: Leaflet.Marker, label: string) {
  const icon = pin.getElement();
  icon?.setAttribute("aria-label", label);
  // Leaflet handles Enter on marker buttons; support Space as well.
  icon?.addEventListener("keydown", (event) => {
    if (event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      pin.fire("click");
    }
  });
}

function bindChoicePopup(
  pin: Leaflet.Marker,
  picker: HTMLElement,
  dialogLabel: string,
  closeLabel: string,
) {
  const icon = pin.getElement();
  pin.bindPopup(picker, { minWidth: 204, maxWidth: 275, autoPanPadding: [16, 16] });
  icon?.setAttribute("aria-haspopup", "dialog");
  icon?.setAttribute("aria-expanded", "false");
  pin.on("popupopen", () => {
    const dialog = pin.getPopup()?.getElement();
    dialog?.setAttribute("role", "dialog");
    dialog?.setAttribute("aria-label", dialogLabel);
    dialog?.querySelector(".leaflet-popup-close-button")?.setAttribute("aria-label", closeLabel);
    icon?.setAttribute("aria-expanded", "true");
    picker.querySelector<HTMLElement>("input, button")?.focus({ preventScroll: true });
  });
  pin.on("popupclose", () => icon?.setAttribute("aria-expanded", "false"));
  picker.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      pin.closePopup();
      icon?.focus({ preventScroll: true });
    }
  });
}

export default function StoreStreetMap({
  city,
  district = "",
  store,
  stores,
  onSelect,
  onCity,
  onDistrict,
}: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [atlas, setAtlas] = useState<Atlas | null>(null);
  const [problem, setProblem] = useState("");
  const onPick = useRef(onSelect);
  const selectCity = useRef(onCity);
  const selectDistrict = useRef(onDistrict);
  useEffect(() => {
    onPick.current = onSelect;
    selectCity.current = onCity;
    selectDistrict.current = onDistrict;
  }, [onSelect, onCity, onDistrict]);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    let active = true;
    let map: Leaflet.Map | undefined;
    let observer: ResizeObserver | undefined;
    import("leaflet")
      .then((L) => {
        if (!active) return;
        map = L.map(element, {
          scrollWheelZoom: false,
          minZoom: 3,
          maxZoom: 19,
          zoomControl: false,
        });
        L.control.zoom({ zoomInTitle: "放大地图", zoomOutTitle: "缩小地图" }).addTo(map);
        L.control.scale({ imperial: false }).addTo(map);
        const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          referrerPolicy: "origin",
          keepBuffer: 1,
          updateWhenIdle: true,
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap 贡献者</a>',
        }).addTo(map);
        tiles.on("tileerror", () => {
          if (active) setProblem("部分街道底图未能载入。仍可查看已核点位，或切回门店分布。");
        });
        tiles.on("load", () => {
          if (
            active &&
            element.querySelector(".leaflet-tile-loaded") &&
            !Array.from(element.querySelectorAll<HTMLImageElement>("img.leaflet-tile")).some(
              (img) => img.complete && !img.naturalWidth,
            )
          )
            setProblem("");
        });
        observer = new ResizeObserver(() => map?.invalidateSize({ pan: false }));
        observer.observe(element);
        setAtlas({ L, map });
      })
      .catch(() => {
        if (active) setProblem("街道地图暂时未能载入。可切回门店分布查看点位。");
      });
    return () => {
      active = false;
      observer?.disconnect();
      map?.remove();
    };
  }, []);

  const { marks, byCity } = useMemo(() => {
    type Located = NonNullable<ReturnType<typeof mapPosition>> & {
      id: string;
      name: string;
      address: string;
    };
    type Coverage = {
      city: string;
      count: number;
      located: number;
      firstId: string;
      location: [number, number] | null;
    };
    const marks: Located[] = [];
    const byCity = new Map<string, Coverage>();
    for (const item of stores) {
      const cityName = cityKeyForMap(item.city);
      const group = byCity.get(cityName) ?? {
        city: cityName,
        count: 0,
        located: 0,
        firstId: item.id,
        location: Object.hasOwn(cityView, cityName) ? cityView[cityName] : null,
      };
      group.count += 1;
      const position = mapPosition(item);
      if (position) {
        group.located += 1;
        // A verified store point can anchor the overview when the city lacks a reference coordinate.
        group.location ??= [position.lat, position.lng];
        marks.push({
          id: item.id,
          address: item.address,
          name: [item.name, item.landmarkHint].filter(Boolean).join(" · "),
          ...position,
        });
      }
      byCity.set(cityName, group);
    }
    return { marks, byCity };
  }, [stores]);
  const centerCredits = useMemo(() => {
    const credits = new Map<string, { title: string; url: string; geoNames: boolean }>();
    for (const name of city ? [city] : byCity.keys()) {
      const source = cityViewSource(name);
      if (!source || !Object.hasOwn(cityView, name)) continue;
      const geoNames =
        /geonames\.org(?:[/:?#]|$)/i.test(source.url) || /geonames/i.test(source.title);
      const url = geoNames && !city ? "https://www.geonames.org/" : source.url;
      credits.set(url, { title: geoNames && !city ? "GeoNames" : source.title, url, geoNames });
    }
    return [...credits.values()];
  }, [city, byCity]);
  const selectedId = store?.id ?? "";
  const districts = useMemo(() => {
    const totals = new Map<string, number>();
    if (city)
      for (const { district } of stores)
        if (district) totals.set(district, (totals.get(district) ?? 0) + 1);
    return [...totals].flatMap(([name, count]) => {
      const centre = districtReference[city + "|" + name];
      return centre ? [{ name, count, lat: centre[0], lng: centre[1], source: centre[2] }] : [];
    });
  }, [stores, city]);
  const districtOverview = Boolean(city && !district && !selectedId && districts.length);
  const localAnchor = districtReference[city + "|" + (district || store?.district || "")];
  useEffect(() => {
    if (!atlas) return;
    const { L, map } = atlas;
    const layer = L.layerGroup().addTo(map);
    const atPosition = new Map<string, typeof marks>();
    for (const mark of city && !districtOverview ? marks : []) {
      const key = `${mark.lat},${mark.lng}`;
      const members = atPosition.get(key);
      if (members) members.push(mark);
      else atPosition.set(key, [mark]);
    }
    for (const members of atPosition.values()) {
      const first = members[0];
      const multi = members.length > 1;
      const chosen = members.some((m) => m.id === selectedId);
      const label = multi
        ? `${members.length} 家门店共用此点 · ${members.map((m) => m.name).join("、")}`
        : first.name + " · " + (first.precision === "building" ? "所在建筑" : "门店点位");
      const badge = document.createElement("span");
      badge.className = [
        multi ? s.groupPin : s.pin,
        multi ? s.multiCity : first.precision === "building" && s.building,
        chosen && s.chosen,
      ]
        .filter(Boolean)
        .join(" ");
      if (multi) badge.textContent = `${members.length} 家`;
      const marker = L.marker([first.lat, first.lng], {
        title: label,
        alt: label,
        keyboard: true,
        zIndexOffset: chosen ? 500 : 0,
        icon: L.divIcon({
          className: "",
          html: badge,
          iconSize: multi ? [45, 28] : [24, 24],
          iconAnchor: multi ? [22, 14] : [12, 12],
        }),
      }).addTo(layer);
      labelMarker(marker, label);
      if (!multi) {
        const text = document.createElement("span");
        text.textContent = label;
        marker.bindTooltip(text, { direction: "top", offset: [0, -10], permanent: chosen });
        marker.on("click", () => onPick.current(first.id));
        continue;
      }
      const picker = document.createElement("div");
      picker.className = s.cityPicker;
      const heading = document.createElement("strong");
      heading.textContent = `相同坐标 · ${members.length} 家门店`;
      picker.append(heading);
      for (const m of members) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = [m.name, m.address].filter(Boolean).join(" · ");
        button.setAttribute("aria-pressed", String(m.id === selectedId));
        button.addEventListener("click", () => {
          marker.closePopup();
          onPick.current(m.id);
        });
        picker.append(button);
      }
      bindChoicePopup(marker, picker, "选择同一位置的门店", "关闭门店清单");
    }
    if (city && !districtOverview) {
      const selected = marks.find((m) => m.id === selectedId);
      if (selected) map.setView([selected.lat, selected.lng], 16, { animate: false });
      else if (localAnchor && (selectedId || !marks.length))
        map.setView([localAnchor[0], localAnchor[1]], 12, { animate: false });
      else if (marks.length)
        map.fitBounds(L.latLngBounds(marks.map((m) => [m.lat, m.lng])), {
          padding: [35, 35],
          maxZoom: 15,
          animate: false,
        });
      else if (Object.hasOwn(cityView, city)) map.setView(cityView[city], 11, { animate: false });
      return () => {
        map.removeLayer(layer);
      };
    }
    const anchors = districtOverview
      ? districts.map((d) => ({
          city: d.name,
          count: d.count,
          located: 0,
          location: [d.lat, d.lng] as [number, number],
        }))
      : [...byCity.values()].flatMap((summary) =>
          summary.location ? [{ ...summary, location: summary.location }] : [],
        );
    const regions = new Map(anchors.map((a) => [a.city, a]));
    const regionName = districtOverview ? "区县" : "城市";
    const unit = districtOverview ? "区" : "城";
    if (!anchors.length)
      return () => {
        map.removeLayer(layer);
      };
    map.fitBounds(L.latLngBounds(anchors.map((a) => a.location)), {
      padding: [35, 35],
      maxZoom: 11,
      animate: false,
    });
    function enterRegion(name: string) {
      if (districtOverview) {
        selectDistrict.current?.(name);
        return;
      }
      if (selectCity.current) selectCity.current(name);
      else {
        const summary = byCity.get(name);
        if (summary) onPick.current(summary.firstId);
      }
    }
    function coverage(name: string) {
      const summary = regions.get(name)!;
      return `${name} · 收录 ${summary.count} 家${districtOverview ? "" : ` · 已定位 ${summary.located} 家`}`;
    }
    function drawRegions() {
      layer.clearLayers();
      const projected = anchors.map(({ city, count, location }) => {
        const { x, y } = map.latLngToContainerPoint(location);
        return { city, count, x, y };
      });
      for (const group of groupCityMarkers(projected)) {
        const members = [...group.cities].sort((a, b) => a.city.localeCompare(b.city, "zh-CN"));
        const multi = members.length > 1;
        const caption = multi ? `${members.length} ${unit}` : String(members[0].count);
        const total = members.reduce((count, m) => count + m.count, 0);
        const mapped = members.reduce((count, m) => count + regions.get(m.city)!.located, 0);
        const totals = `收录 ${total} 家${districtOverview ? "" : `，已定位 ${mapped} 家`}`;
        const label = multi
          ? `${caption} · ${members
              .slice(0, 5)
              .map((m) => m.city)
              .join("、")}${members.length > 5 ? "等" : ""}，${totals}，选择${regionName}`
          : `${coverage(members[0].city)} · ${regionName}代表点`;
        const badge = document.createElement("span");
        badge.className = [s.groupPin, multi && s.multiCity, districtOverview && s.districtPin]
          .filter(Boolean)
          .join(" ");
        badge.textContent = caption;
        const location = multi
          ? map.containerPointToLatLng([group.x, group.y])
          : regions.get(members[0].city)!.location;
        const pin = L.marker(location, {
          title: label,
          alt: label,
          keyboard: true,
          icon: L.divIcon({
            className: "",
            html: badge,
            iconSize: [group.width, group.height],
            iconAnchor: [group.width / 2, group.height / 2],
          }),
        }).addTo(layer);
        labelMarker(pin, label);
        if (!multi) {
          const text = document.createElement("span");
          text.textContent = coverage(members[0].city);
          pin.bindTooltip(text, { direction: "right", offset: [12, 0] });
          pin.on("click", () => enterRegion(members[0].city));
          continue;
        }
        const picker = document.createElement("div");
        picker.className = s.cityPicker;
        const heading = document.createElement("strong");
        heading.textContent = `${caption} · ${totals}`;
        picker.append(heading);
        for (const item of members) {
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = coverage(item.city);
          button.addEventListener("click", () => enterRegion(item.city));
          picker.append(button);
        }
        if (members.length > 8) {
          const search = document.createElement("input");
          search.type = "search";
          search.placeholder = `查找组内${regionName}`;
          search.setAttribute("aria-label", search.placeholder);
          const empty = document.createElement("span");
          empty.textContent = `没有匹配的${regionName}`;
          empty.hidden = true;
          const buttons = Array.from(picker.querySelectorAll("button"));
          search.addEventListener("input", () => {
            const q = search.value.trim();
            let found = false;
            buttons.forEach((b, index) => {
              b.hidden = !members[index].city.includes(q);
              found ||= !b.hidden;
            });
            empty.hidden = found;
          });
          heading.after(search);
          picker.append(empty);
        }
        bindChoicePopup(pin, picker, `选择邻近${regionName}`, `关闭${regionName}清单`);
      }
    }
    drawRegions();
    map.on("zoomend resize", drawRegions);
    return () => {
      map.off("zoomend resize", drawRegions);
      map.removeLayer(layer);
    };
  }, [atlas, marks, byCity, selectedId, city, districtOverview, districts, localAnchor]);

  const missingPlace = store && !mapPosition(store);
  const mappedCities = [...byCity.values()].filter((summary) => summary.location).length;
  const hasViewport = city
    ? Object.hasOwn(cityView, city) || marks.length > 0 || districts.length > 0
    : mappedCities > 0;
  return (
    <section className={s.wrap} aria-label="街道地图">
      <div
        className={s.canvas}
        ref={box}
        aria-label={(city || "全部城市") + "街道底图"}
        hidden={!hasViewport}
      />
      {hasViewport && (
        <div className={s.key}>
          {districtOverview ? (
            <>
              <strong>区县代表点</strong>
              <span>单区县显示收录数，邻近区县可展开选择。</span>
              <span>
                {districts.length} 个区县有代表坐标 · 当前筛选共 {stores.length} 家
              </span>
            </>
          ) : city ? (
            <>
              <span>
                <i />
                门店点位
              </span>
              <span>
                <i />
                所在建筑
              </span>
            </>
          ) : (
            <>
              <strong>城市代表点</strong>
              <span>
                收录 {stores.length} 家 · 已定位 {marks.length} 家（含建筑点）
              </span>
              <span>单城标记显示收录数，多城标记可点选。</span>
              {mappedCities < byCity.size && (
                <span>{byCity.size - mappedCities} 座城市缺少代表坐标，可在下方城市名录查看。</span>
              )}
            </>
          )}
        </div>
      )}
      {districtOverview && (
        <div className={s.credits}>
          <span>区县代表坐标</span>
          {districts.some((d) => d.source.includes("geonames.org/")) && (
            <span>
              <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">
                GeoNames
              </a>
              {" · "}
              <a
                href="https://creativecommons.org/licenses/by/4.0/"
                target="_blank"
                rel="noopener noreferrer"
              >
                CC BY 4.0
              </a>
            </span>
          )}
          {districts.some((d) => d.source.includes("wikidata.org/")) && (
            <span>
              <a href="https://www.wikidata.org/" target="_blank" rel="noopener noreferrer">
                Wikidata
              </a>
              {" · "}
              <a
                href="https://www.wikidata.org/wiki/Wikidata:Licensing"
                target="_blank"
                rel="noopener noreferrer"
              >
                CC0
              </a>
            </span>
          )}
        </div>
      )}
      {district && localAnchor && (
        <div className={s.credits}>
          <a href={localAnchor[2]} target="_blank" rel="noopener noreferrer">
            {district}代表点来源
          </a>
          {localAnchor[2].includes("geonames.org/") && (
            <a
              href="https://creativecommons.org/licenses/by/4.0/"
              target="_blank"
              rel="noopener noreferrer"
            >
              GeoNames · CC BY 4.0
            </a>
          )}
          {localAnchor[2].includes("wikidata.org/") && (
            <a
              href="https://www.wikidata.org/wiki/Wikidata:Licensing"
              target="_blank"
              rel="noopener noreferrer"
            >
              Wikidata · CC0
            </a>
          )}
        </div>
      )}
      {centerCredits.length > 0 && (
        <div className={s.credits}>
          <span>城市代表坐标</span>
          {centerCredits.map((source) => (
            <span key={source.url}>
              <a href={source.url} target="_blank" rel="noopener noreferrer">
                {source.title}
              </a>
              {source.geoNames && (
                <>
                  {" "}
                  ·{" "}
                  <a
                    href="https://creativecommons.org/licenses/by/4.0/"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    CC BY 4.0
                  </a>
                </>
              )}
            </span>
          ))}
        </div>
      )}
      {city && marks.length === 0 && stores.length > 0 ? (
        <p className={s.note}>
          {city}当前筛选收录 {stores.length} 家，门店坐标均待核。
          {districtOverview ? "可点选区县查看地址。" : "可在名录中按店名或地址查找。"}
        </p>
      ) : !hasViewport ? (
        <p className={s.note}>
          {stores.length ? "当前筛选暂无已核定位，可在名录查看地址。" : "当前筛选没有门店。"}
        </p>
      ) : missingPlace ? (
        <p className={s.note}>这家店的坐标待核。图中显示当前城市范围内已有依据的点位。</p>
      ) : null}
      {hasViewport && problem && (
        <p role="status" className={s.note}>
          {problem}
        </p>
      )}
    </section>
  );
}
