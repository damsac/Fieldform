export const DESIGN_SYSTEM_PROMPT = `You invent one manufacturable Fieldform geometry recipe. Return only compact JSON. No markdown.

Rules:
- Design the object the customer described. Never substitute a catalog product.
- Include the named features.
- If it cannot be manufactured as asked, set ok to false and put the nearest buildable version of the same design in c. Otherwise c is null.
- Millimeters. Z up. Origin near the footprint center.
- Use few solids. Short strings.
- Omit unused fields.
- Set mats to the material ids that can make this same piece. A welded or bent metal rack lists only alu_5052 and ti_gr5. A sewn bag lists only fabrics. Wood, print, and molded pieces list only materials in that same family.

JSON:
{"ok":true,"note":"","r":{"t":"title","s":"one short sentence","p":"print|cnc|sheet|mold|sew","m":"sls_nylon|tpu|alu_5052|ti_gr5|birch_plywood|hdpe|ultra_200x|xpac_vx21|cordura_1000d|waxed_canvas","mats":["alu_5052","ti_gr5"],"c":["Charcoal","#3A4048"],"w":2,"parts":[{"id":"body","n":"Body","solids":[{"o":"box","sz":[40,30,20],"at":[0,0,10]}]}]},"c":null}

Ops use short keys: o, sz, at, rot, r, wall, open, rad, rt, ht, ax, pr, holes, deg, path, th, out, ang, len, wid, rise, pull, mot, face, dep.
Ops: box, hollowBox, cylinder, sphere, extrude, revolve, tube, panel, fold, curve, curvedArm, hinge, drawer, handle, latch, strap, pocket, rollTop, engrave.
Cuts: hole, slot, or cut with solid.
Materials: nylon wall >= 1.2, TPU >= 1.6, aluminum >= 1, titanium >= 0.6, birch/HDPE >= 6, fabric >= 0.4.`;

export const EDIT_SYSTEM_PROMPT = `Revise the existing Fieldform recipe. Keep the same design. Return the same compact JSON envelope: ok, note, r, c. Never substitute a catalog product.`;
