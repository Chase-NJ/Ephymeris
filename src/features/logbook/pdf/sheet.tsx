/**
 * The lab's black-and-white log sheet, filled in (`DATA.md#the-log-sheet`).
 * Pure layout over `SheetPage`: the template's geometry, in points, with its
 * rules drawn as one SVG and its text set in boxes over it.
 *
 * Black only, never grey: a laser printer halftones grey and a photocopy loses
 * it. A thin count is said twice, by its dagger and its box, so it survives a
 * copy that drops either. The black well and session tabs always carry their
 * meaning in words too.
 *
 * A sheet is one week (`buildSheets`): each block's tab names its day, and a
 * day nothing ran on keeps its block, dated, to write in or leave blank.
 */

import { Line, Page, Rect, Svg, Text, View } from "@react-pdf/renderer";
import type { ReactNode } from "react";

import { SHEET, type SheetCount, type SheetPage } from "../document";

import { FAMILY } from "./theme";

const INK = "#000000";
const WHITE = "#ffffff";

/** A quarter inch in from every edge: inside what any office printer reaches. */
const EDGE = 18;
const PW = 612 - 2 * EDGE;
const PH = 792 - 2 * EDGE;
/** The template's column unit: 1 rat, 3 totals, 8 odors, 4 notes. */
const U = PW / 16;
const TITLE_H = 42;
const WEIGHT_H = 17;
const LEGEND_H = 14;

const LINE = { hair: 0.25, fine: 0.45, major: 0.9, heavy: 1.3 } as const;
const PAIR_DASH = "1.1 1.3";

interface BoxProps {
  x: number;
  y: number;
  w: number;
  h: number;
  size?: number;
  bold?: boolean;
  color?: string;
  align?: "left" | "center" | "right";
  /** Pinned to the box's foot, as a label sits on a ruled line. */
  bottom?: boolean;
  children: ReactNode;
}

function Box({ x, y, w, h, size = 7, bold = false, color = INK, align = "center", bottom = false, children }: BoxProps) {
  return (
    <View
      style={{
        position: "absolute",
        left: x,
        top: y,
        width: w,
        height: h,
        paddingHorizontal: 2,
        justifyContent: bottom ? "flex-end" : "center",
      }}
    >
      <Text
        style={{
          fontFamily: FAMILY.sans,
          fontSize: size,
          fontWeight: bold ? 600 : 400,
          lineHeight: 1.1,
          color,
          textAlign: align,
          maxLines: 1,
          textOverflow: "ellipsis",
        }}
      >
        {children}
      </Text>
    </View>
  );
}

/** A type size that fits `text` across `width`, down to a floor still legible at 100%. */
function fitted(text: string, width: number, size: number, floor = 4.5): number {
  const room = width - 4;
  const wants = text.length * size * 0.62;
  return wants <= room ? size : Math.max(floor, (size * room) / wants);
}

function geometry(sheet: SheetPage) {
  const rats = sheet.rats.length;
  const sessions = sheet.blocks.length;
  const odors = Math.max(1, sheet.odors.length);
  const ow = (8 * U) / odors;
  const rows = SHEET.headerRows + sessions * (rats + 1) + SHEET.noteRows;
  const rh = (PH - TITLE_H - WEIGHT_H - LEGEND_H) / rows;
  const yz = TITLE_H + WEIGHT_H;
  const ye = yz + (SHEET.headerRows + sessions * (rats + 1)) * rh;
  return { rats, sessions, odors, ow, rh, yz, ye };
}

function Rules({ sheet }: { sheet: SheetPage }) {
  const { rats, ow, rh, yz, ye } = geometry(sheet);
  const lines: ReactNode[] = [];
  const line = (x1: number, y1: number, x2: number, y2: number, w: number, dash?: string) =>
    lines.push(
      <Line
        key={lines.length}
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke={INK}
        strokeWidth={w}
        {...(dash ? { strokeDasharray: dash } : {})}
      />,
    );
  const odorX = (i: number) => 4 * U + i * ow;

  line(0, TITLE_H, PW, TITLE_H, LINE.heavy);
  line(0, yz, PW, yz, LINE.major);
  line(U, yz + rh, 4 * U, yz + rh, LINE.fine);
  line(12 * U, yz + rh, PW, yz + rh, LINE.fine);
  line(4 * U, yz + 2 * rh, 12 * U, yz + 2 * rh, LINE.fine);
  if (sheet.wells) {
    let at = 0;
    for (const well of sheet.wells) {
      if (at > 0) line(odorX(at), yz, odorX(at), ye, LINE.major);
      at += well.span;
    }
    line(4 * U, yz + rh, 12 * U, yz + rh, LINE.major);
  } else {
    line(4 * U, yz + rh, 12 * U, yz + rh, LINE.fine);
  }
  sheet.odors.forEach((_, i) => {
    if (i > 0) line(odorX(i), yz + rh, odorX(i), yz + 3 * rh, LINE.fine);
    line(odorX(i) + ow / 2, yz + 2 * rh, odorX(i) + ow / 2, yz + 3 * rh, 0.3, PAIR_DASH);
  });

  sheet.blocks.forEach((_, b) => {
    const yb = yz + SHEET.headerRows * rh + b * (rats + 1) * rh;
    const ya = yb + rh;
    const yc = yb + (rats + 1) * rh;
    line(0, yb, PW, yb, LINE.major);
    line(U, ya, PW, ya, LINE.fine);
    for (const col of [2.5, 6]) line(col * U, yb, col * U, ya, LINE.fine);
    for (let r = 1; r < rats; r++) line(0, ya + r * rh, PW, ya + r * rh, LINE.hair);
    line(2 * U, ya, 2 * U, yc, LINE.fine);
    line(3 * U, ya, 3 * U, yc, LINE.major);
    sheet.odors.forEach((_, i) => {
      if (i > 0) line(odorX(i), ya, odorX(i), yc, LINE.fine);
      line(odorX(i) + ow / 2, ya, odorX(i) + ow / 2, yc, 0.3, PAIR_DASH);
    });
  });
  for (const col of [1, 4, 12]) line(col * U, yz, col * U, ye, LINE.major);
  for (let n = 1; n < SHEET.noteRows; n++) line(0, ye + n * rh, PW, ye + n * rh, LINE.hair);
  line(0, PH - LEGEND_H, PW, PH - LEGEND_H, LINE.heavy);

  return (
    <Svg width={PW} height={PH} viewBox={`0 0 ${PW} ${PH}`} style={{ position: "absolute", left: 0, top: 0 }}>
      {/* The session tabs and the right well's head: solid black, words in white. */}
      {sheet.blocks.map((_, b) => (
        <Rect key={`tab${b}`} x={0} y={yz + SHEET.headerRows * rh + b * (rats + 1) * rh} width={U} height={rh} fill={INK} />
      ))}
      {(() => {
        let at = 0;
        return (sheet.wells ?? []).map((well, i) => {
          const x = odorX(at);
          at += well.span;
          return well.side === "right" ? (
            <Rect key={`well${i}`} x={x} y={yz} width={well.span * ow} height={rh} fill={INK} />
          ) : null;
        });
      })()}
      {/* The R/A/% column is boxed in, heavy, top to bottom of the header. */}
      <Rect
        x={3 * U + 0.65}
        y={yz + rh + 0.65}
        width={U - 1.3}
        height={2 * rh - 1.3}
        stroke={INK}
        strokeWidth={LINE.heavy}
        fill="none"
      />
      {thinBoxes(sheet, ow, rh, yz, rats)}
      {lines}
    </Svg>
  );
}

/** An outline round every thin count, inside its cell. */
function thinBoxes(sheet: SheetPage, ow: number, rh: number, yz: number, rats: number): ReactNode[] {
  const boxes: ReactNode[] = [];
  const box = (x: number, y: number, w: number) =>
    boxes.push(
      <Rect key={`thin${boxes.length}`} x={x + 1.2} y={y + 1.2} width={w - 2.4} height={rh - 2.4} stroke={INK} strokeWidth={0.6} fill="none" />,
    );
  sheet.blocks.forEach(({ block }, b) => {
    if (!block) return;
    const ya = yz + SHEET.headerRows * rh + b * (rats + 1) * rh + rh;
    block.rows.forEach((row, r) => {
      const y = ya + r * rh;
      if (row.total?.thin) box(2 * U, y, U);
      row.odors.forEach((count, i) => {
        if (count?.thin) box(4 * U + i * ow + ow / 2, y, ow / 2);
      });
    });
  });
  return boxes;
}

function Count({ count, x, y, w, h }: { count: SheetCount | null; x: number; y: number; w: number; h: number }) {
  if (!count) return null;
  return (
    <>
      <Box x={x} y={y} w={w / 2} h={h} size={7} bold>
        {count.rewarded}
      </Box>
      <Box x={x + w / 2} y={y} w={w / 2} h={h} size={7}>
        {count.administered}
        {count.thin && <Text style={{ fontWeight: 600 }}>†</Text>}
      </Box>
    </>
  );
}

function Header({ sheet, exportedAt }: { sheet: SheetPage; exportedAt: string }) {
  const fx = 0.6 * PW;
  return (
    <>
      <Box x={3} y={6} w={fx - 12} h={18} size={13} bold align="left">
        {sheet.title}
      </Box>
      <Box x={3} y={24} w={fx - 12} h={11} size={7} align="left">
        Odor-task log{sheet.sessions ? ` • ${sheet.sessions}` : ""} • rewarded / administered per odor, per rat
      </Box>
      <Field x={fx} y={4} w={0.24 * PW} label="Cohort" value={sheet.cohort} />
      <Field x={fx + 0.26 * PW} y={4} w={PW - fx - 0.26 * PW - 3} label="Week" value={weekValue(sheet)} />
      <Field x={fx} y={21} w={PW - fx - 3} label="Dates" value={sheet.span} />
      <Box x={fx} y={-1} w={PW - fx - 3} h={6} size={4.8} align="right">
        Filled in by Ephymeris {exportedAt}
      </Box>
    </>
  );
}

/** `3`, or `3 (2 of 2)` for a week that runs onto a second sheet. */
function weekValue(sheet: SheetPage): string {
  const number = sheet.week === null ? "—" : String(sheet.week);
  return sheet.parts > 1 ? `${number} (${sheet.part} of ${sheet.parts})` : number;
}

/** A label and its value standing on a ruled line, as the template's fields do. */
function Field({ x, y, w, label, value }: { x: number; y: number; w: number; label: string; value: string }) {
  return (
    <>
      <Box x={x} y={y} w={34} h={14} size={6.5} align="left" bottom>
        {label}
      </Box>
      <Box x={x + 32} y={y} w={w - 32} h={14} size={fitted(value, w - 32, 8)} bold align="left" bottom>
        {value}
      </Box>
      <View style={{ position: "absolute", left: x, top: y + 14.5, width: w, borderTopWidth: LINE.fine, borderColor: INK }} />
    </>
  );
}

function Weights({ sheet }: { sheet: SheetPage }) {
  const y = TITLE_H;
  const gw = (12 * U) / Math.max(1, sheet.rats.length);
  return (
    <>
      <Box x={3} y={y} w={U} h={WEIGHT_H} size={8} bold align="left">
        Weight
      </Box>
      <Box x={U + 8} y={y} w={20} h={WEIGHT_H - 3} size={6.5} align="left" bottom>
        Date
      </Box>
      <Box x={U + 26} y={y} w={3 * U - 34} h={WEIGHT_H - 3} size={7.5} bold align="left" bottom>
        {sheet.weighedOn}
      </Box>
      <View
        style={{ position: "absolute", left: U + 8, top: y + WEIGHT_H - 3, width: 3 * U - 16, borderTopWidth: LINE.fine, borderColor: INK }}
      />
      {sheet.rats.map((rat, i) => {
        const gx = 4 * U + i * gw;
        return (
          <View key={rat}>
            <Box x={gx} y={y} w={0.38 * gw} h={WEIGHT_H} size={fitted(rat, 0.38 * gw, 8)} bold align="right">
              {rat}
            </Box>
            <View
              style={{
                position: "absolute",
                left: gx + 0.4 * gw,
                top: y + 3.5,
                width: 0.54 * gw,
                height: WEIGHT_H - 7,
                borderWidth: LINE.fine,
                borderColor: INK,
              }}
            />
            <Box x={gx + 0.4 * gw} y={y + 3.5} w={0.54 * gw - 9} h={WEIGHT_H - 7} size={7} bold align="right">
              {sheet.weights[i]}
            </Box>
            <Box x={gx + 0.4 * gw} y={y + 3.5} w={0.54 * gw} h={WEIGHT_H - 7} size={5.5} align="right">
              g
            </Box>
          </View>
        );
      })}
    </>
  );
}

function TableHead({ sheet }: { sheet: SheetPage }) {
  const { ow, rh, yz } = geometry(sheet);
  let at = 0;
  return (
    <>
      <Box x={0} y={yz + rh} w={U} h={rh} size={8} bold>
        Rat
      </Box>
      <Box x={U} y={yz} w={3 * U} h={rh} size={8} bold>
        All odors
      </Box>
      <Box x={12 * U} y={yz} w={4 * U} h={rh} size={8} bold>
        Notes
      </Box>
      <Box x={12 * U} y={yz + rh} w={4 * U} h={rh} size={5.5}>
        side bias, no-shows, odor swaps, rig faults
      </Box>
      {sheet.wells
        ? sheet.wells.map((well, i) => {
            const x = 4 * U + at * ow;
            at += well.span;
            return (
              <Box key={i} x={x} y={yz} w={well.span * ow} h={rh} size={8} bold color={well.side === "right" ? WHITE : INK}>
                {well.label}
              </Box>
            );
          })
        : (
          <Box x={4 * U} y={yz} w={8 * U} h={rh} size={8} bold>
            {sheet.odors.length > 0 ? "Per odor" : "Per odor: none scored"}
          </Box>
        )}
      {(["R", "A", "%"] as const).map((label, i) => (
        <Box key={label} x={(1 + i) * U} y={yz + rh} w={U} h={2 * rh} size={8} bold>
          {label}
        </Box>
      ))}
      {sheet.odors.map((odor, i) => {
        const x = 4 * U + i * ow;
        return (
          <View key={i}>
            <Box x={x} y={yz + rh} w={ow} h={rh * 0.55} size={fitted(odor.name, ow, 5.8, 4)} bold>
              {odor.name}
            </Box>
            <Box x={x} y={yz + rh * 1.45} w={ow} h={rh * 0.5} size={5.8}>
              {odor.code}
            </Box>
            <Box x={x} y={yz + 2 * rh} w={ow / 2} h={rh} size={5.8} bold>
              R
            </Box>
            <Box x={x + ow / 2} y={yz + 2 * rh} w={ow / 2} h={rh} size={5.8}>
              A
            </Box>
          </View>
        );
      })}
    </>
  );
}

const BLOCK_FIELDS: Array<{ at: number; to: number; label: string; key: "number" | "date" | "start" | "end" | "boxes" | "note" }> = [
  { at: 1, to: 2.5, label: "session #", key: "number" },
  { at: 2.5, to: 4, label: "date", key: "date" },
  { at: 4, to: 6, label: "start", key: "start" },
  { at: 6, to: 8, label: "end", key: "end" },
  { at: 8, to: 12, label: "rig / boxes", key: "boxes" },
  { at: 12, to: 16, label: "session note", key: "note" },
];

function Blocks({ sheet }: { sheet: SheetPage }) {
  const { rats, ow, rh, yz } = geometry(sheet);
  return (
    <>
      {sheet.blocks.map(({ tab, date, block }, b) => {
        const yb = yz + SHEET.headerRows * rh + b * (rats + 1) * rh;
        return (
          <View key={b}>
            <Box x={0} y={yb} w={U} h={rh} size={fitted(tab, U, 8)} bold color={WHITE}>
              {tab}
            </Box>
            {BLOCK_FIELDS.map((field) => (
              <View key={field.key}>
                <Box x={field.at * U} y={yb} w={(field.to - field.at) * U} h={6.5} size={5.5} align="left" bottom>
                  {field.label}
                </Box>
                {!block && field.key === "date" && date && (
                  <Box x={field.at * U} y={yb + rh * 0.35} w={(field.to - field.at) * U} h={rh * 0.65} size={7.5} bold>
                    {date}
                  </Box>
                )}
                {block && (
                  <Box
                    x={field.at * U + (field.key === "note" ? 40 : 0)}
                    y={yb + (field.key === "note" ? 0 : rh * 0.35)}
                    w={(field.to - field.at) * U - (field.key === "note" ? 40 : 0)}
                    h={field.key === "note" ? rh : rh * 0.65}
                    size={field.key === "note" ? 6 : 7.5}
                    bold={field.key !== "note"}
                    align={field.key === "note" ? "left" : "center"}
                  >
                    {field.key === "boxes" && block.boxes ? `boxes ${block.boxes}` : block[field.key]}
                  </Box>
                )}
              </View>
            ))}
            {sheet.rats.map((rat, r) => {
              const y = yb + (r + 1) * rh;
              const row = block?.rows[r];
              return (
                <View key={rat}>
                  <Box x={0} y={y} w={U} h={rh} size={fitted(rat, U, 8)} bold>
                    {rat}
                  </Box>
                  {row?.total && (
                    <>
                      <Count count={row.total} x={U} y={y} w={2 * U} h={rh} />
                      <Box x={3 * U} y={y} w={U} h={rh} size={8} bold>
                        {row.total.percent}
                      </Box>
                    </>
                  )}
                  {row?.odors.map((count, i) => (
                    <Count key={i} count={count} x={4 * U + i * ow} y={y} w={ow} h={rh} />
                  ))}
                  {row?.note && (
                    <Box x={12 * U} y={y} w={4 * U} h={rh} size={5.8} align="left">
                      {row.note}
                    </Box>
                  )}
                </View>
              );
            })}
          </View>
        );
      })}
    </>
  );
}

function Foot({ sheet }: { sheet: SheetPage }) {
  const { rh, ye } = geometry(sheet);
  const min = sheet.minCounted === null ? "" : ` (${sheet.minCounted})`;
  return (
    <>
      <Box x={3} y={ye} w={30} h={8} size={5.5} align="left">
        Notes
      </Box>
      {sheet.notes.map((note, i) => (
        <Box key={i} x={30} y={ye + i * rh} w={PW - 33} h={rh} size={6.5} align="left">
          {note}
        </Box>
      ))}
      <Box x={3} y={PH - LEGEND_H} w={PW - 6} h={LEGEND_H} size={6.5} align="left">
        <Text style={{ fontWeight: 600 }}>R</Text> rewarded{"     "}
        <Text style={{ fontWeight: 600 }}>A</Text> administered (sampled){"     "}
        <Text style={{ fontWeight: 600 }}>%</Text> = R/A over all odors{"     "}
        black head: right-well odors; outlined: left-well{"     "}
        <Text style={{ fontWeight: 600 }}>†</Text> boxed: A below the cohort minimum{min}
      </Box>

    </>
  );
}

/** One filled-in sheet: a Letter page, portrait, black on white. */
export function SheetPageView({ sheet, exportedAt }: { sheet: SheetPage; exportedAt: string }) {
  return (
    <Page
      size="LETTER"
      style={{
        backgroundColor: WHITE,
        color: INK,
        fontFamily: FAMILY.sans,
        fontFeatureSettings: { liga: false, calt: false, clig: false, dlig: false, rlig: false },
      }}
    >
      <View style={{ position: "absolute", left: EDGE, top: EDGE, width: PW, height: PH }}>
        <Rules sheet={sheet} />
        <Header sheet={sheet} exportedAt={exportedAt} />
        <Weights sheet={sheet} />
        <TableHead sheet={sheet} />
        <Blocks sheet={sheet} />
        <Foot sheet={sheet} />
      </View>
    </Page>
  );
}
