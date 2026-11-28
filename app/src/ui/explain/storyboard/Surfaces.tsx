import { boardPoint, type Point, type Surface } from '@runeazy/learn-content/lessons/explain/storyboardModel'

export function surfacePolygon(points: Point[], turn: number, elevation = 0) {
  return points.map(point => boardPoint(point, turn, elevation).join(',')).join(' ')
}

const pcb: Point[] = [[86, 65], [815, 65], [815, 325], [734, 375], [86, 375]]
const pinRows = Array.from({ length: 13 }, (_, index) => 210 + index * 34)

function CircuitBoard({ compact, turn }: { compact: boolean; turn: number }) {
  if (compact) return <>
    <rect x="25" y="20" width="350" height="353" rx="24" className="vs-pcb" />
    <path d="M50 350 H350 M50 55 H350 M50 55 V350 M350 55 V350" className="vs-copper" />
  </>
  const line = (points: Point[]) => surfacePolygon(points, turn)
  return <>
    <polygon className="vs-pcb-shadow" points={surfacePolygon(pcb, turn, -14)} />
    <polygon className="vs-pcb" points={line(pcb)} />
    {pinRows.map(x => <polyline key={x} className="vs-copper" points={line([[x, 70], [x, 112], [450 + (x - 450) * .7, 152], [450 + (x - 450) * .7, 275], [x, 310], [x, 370]])} />)}
    {([[114, 95], [114, 340], [787, 95], [752, 333]] as Point[]).map(point => {
      const [x, y] = boardPoint(point, turn)
      return <circle key={point.join(',')} className="vs-screw" cx={x} cy={y} r="7" />
    })}
  </>
}

function Handset({ compact }: { compact: boolean }) {
  const x = compact ? 22 : 34
  const y = compact ? 14 : 53
  const w = compact ? 356 : 238
  const h = compact ? 158 : 330
  return <>
    <rect x={x} y={y} width={w} height={h} rx="27" className="vs-phone" />
    <rect x={x + 8} y={y + 8} width={w - 16} height={h - 16} rx="21" className="vs-screen" />
    <rect x={x + w / 2 - 22} y={y + 12} width="44" height="7" rx="4" className="vs-phone-camera" />
    <path d={`M${x + w / 2 - 26} ${y + h - 13} h52`} className="vs-phone-bar" />

  </>
}

/** Simplified land outlines used only as geographic context for illustrated routes. */
export const mapPoint = ([x, y]: Point, compact: boolean): Point => compact ? [x * 4 / 9, 66 + y * 4 / 9] : [x, y]

function World({ compact }: { compact: boolean }) {
  return <g transform={compact ? 'translate(0 66) scale(.44444444)' : undefined}>
    <rect x="18" y="31" width="864" height="361" rx="26" className="vs-ocean" />
    {[105, 180, 255, 330].map(y => <path key={y} d={`M19 ${y}H881`} className="vs-map-grid" />)}
    {[155, 305, 455, 605, 755].map(x => <path key={x} d={`M${x} 32V391`} className="vs-map-grid" />)}
    <path className="vs-land" d="M47 95 102 70 155 71 207 86 230 67 278 84 279 104 254 122 227 122 219 143 245 152 226 170 209 176 187 198 170 221 194 231 209 250 196 262 171 248 154 216 130 212 115 187 100 178 101 146 81 127 56 133 38 119Z M245 247 269 257 293 268 319 280 314 307 289 333 278 362 255 379 239 358 236 328 217 305 216 278 224 260Z M276 60 309 52 348 60 330 108 308 122 283 102Z M406 159 423 139 440 120 460 124 475 97 498 93 502 115 483 141 518 132 531 151 525 176 500 179 483 168 462 174 453 194 417 192Z M455 192 485 188 508 201 526 199 541 219 535 249 517 270 507 302 485 317 469 299 457 274 455 244 436 226 429 209Z M517 129 552 108 590 93 634 101 656 85 711 99 748 89 811 106 851 124 827 145 796 148 788 175 758 176 751 206 727 213 716 244 691 242 681 261 658 223 630 217 619 248 605 259 589 239 572 201 542 184 520 177Z M777 207 781 196 784 193 786 181 793 178 796 186 790 194 789 204 780 209Z M774 213 777 207 780 211 777 217Z M698 264 730 265 741 278 771 282 780 296 748 295 723 287 708 285Z M744 308 773 296 804 301 823 326 819 352 797 362 765 347 734 354 726 335Z" />
  </g>
}

export function Backdrop({ surface, compact, turn }: { surface: Surface; compact: boolean; turn: number }) {
  if (surface === 'phone') return <Handset compact={compact} />
  if (surface === 'world') return <World compact={compact} />
  if (surface === 'board') return <CircuitBoard compact={compact} turn={turn} />
  return null
}
