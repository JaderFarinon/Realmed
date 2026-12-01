const express = require("express"),
  { modulePermission } = require("../middleware/permission"),
  ops = require("../services/inventoryOperations"),
  { generatePurchaseOrderPdf } = require("../services/purchaseOrderPdf"),
  { isAdmin, allSectors } = require("../services/inventoryWorkflow");
const collaboration = require('../services/purchaseOrderCollaboration');
module.exports = ({ db, wrap }) => {
  const router = express.Router();
  for (const [slug, table, module, purchase] of [
    ["consumptions", "inventory_consumptions", "inventory_consumptions", false],
    [
      "purchase-orders",
      "inventory_purchase_orders",
      "inventory_purchase_orders",
      true,
    ],
  ]) {
    router.get(
      "/" + slug + "-options",
      modulePermission(module),
      wrap(async (req, res) => {
        let sectors = db("inventory_sectors")
          .where({ active: true })
          .orderBy("name");
        if (!(purchase ? allSectors(req.user) : isAdmin(req.user)))
          sectors.where("id", req.user.sector_id || -1);
        sectors = await sectors;
        if (!sectors.length)
          throw Object.assign(
            new Error(
              "Vincule o usuário a um setor ativo em Configurações → Permissões.",
            ),
            { status: 422 },
          );
        const sectorId = await ops.sector(
          db,
          req.user,
          req.query.sector_id || req.user.sector_id || sectors[0].id,
          purchase,
        );
        const products = await db("inventory_products as p")
          .leftJoin("inventory_balances as b", function () {
            this.on("b.product_id", "=", "p.id").andOn(
              "b.sector_id",
              "=",
              db.raw("?", [sectorId]),
            );
          })
          .where("p.active", true)
          .select("p.*", db.raw("COALESCE(b.quantity,0) as balance"))
          .orderBy("p.name");
        const suppliers = purchase
          ? await db('inventory_suppliers').where({ active: 1 }).orderBy('name').select('id', 'name', 'cnpj')
          : [];
        res.json({ sectors, sector_id: sectorId, products, suppliers });
      }),
    );
    router.get(
      "/" + slug,
      modulePermission(module),
      wrap(async (req, res) => {
        const q = ops
          .scope(db(table + " as h"), req.user, purchase)
          .join("inventory_sectors as s", "s.id", "h.sector_id")
          .join("users as u", "u.id", "h.created_by")
          .leftJoin("people as p", "p.id", "u.person_id")
          .leftJoin('inventory_suppliers as supplier', 'supplier.id', 'h.supplier_id')
          .select(
            "h.id",
            "h.sector_id",
            "h.created_by",
            "h.notes",
            "h.created_at",
            "s.name as sector_name",
            db.raw("COALESCE(p.full_name,u.username) as requester_name"),
            'supplier.name as supplier_name',
          );
        if (purchase) q.select("h.status", "h.source", "h.revision", 'h.delivery_estimate', 'h.tracking_code');
        res.json(await q.orderBy("h.id", "desc"));
      }),
    );
    router.get(
      "/" + slug + "/:id",
      modulePermission(module),
      wrap(async (req, res) => {
        const row = await ops.access(db, req.user, req.params.id, purchase);
        delete row.request_hash;
        delete row.request_key;
        row.items = await db(
          (purchase
            ? "inventory_purchase_order_items"
            : "inventory_consumption_items") + " as i",
        )
          .join("inventory_products as p", "p.id", "i.product_id")
          .where(purchase ? "i.purchase_order_id" : "i.consumption_id", row.id)
          .select("i.*", "p.name as product_name", "p.code");
        if (purchase) {
          const complete = await collaboration.detail(db, row.id);
          row.supplier_name = complete.supplier_name;
          row.delivery_estimate = complete.delivery_estimate;
          row.tracking_code = complete.tracking_code;
          row.supplier_notes = complete.supplier_notes;
          row.buyer_notes = complete.buyer_notes;
          row.history = complete.history;
        }
        res.json(row);
      }),
    );
  }
  router.post(
    "/consumptions",
    modulePermission("inventory_consumptions", "create"),
    wrap(async (req, res) =>
      res.status(201).json(await ops.consume(db, req.user, req.body)),
    ),
  );
  router.post(
    "/purchase-orders",
    modulePermission("inventory_purchase_orders", "create"),
    wrap(async (req, res) =>
      res.status(201).json(await ops.purchase(db, req.user, req.body)),
    ),
  );
  router.get(
    "/purchase-orders/:id/pdf",
    modulePermission("inventory_purchase_orders"),
    wrap(async (req, res) => {
      const order = await ops.access(db, req.user, req.params.id, true);
      const header = await db("inventory_purchase_orders as h")
        .join("inventory_sectors as s", "s.id", "h.sector_id")
        .join("users as u", "u.id", "h.created_by")
        .leftJoin("people as p", "p.id", "u.person_id")
        .where("h.id", order.id)
        .select(
          "h.*",
          "s.name as sector_name",
          db.raw("COALESCE(p.full_name,u.username) as requester_name"),
        )
        .first();
      const items = await db("inventory_purchase_order_items as i")
        .join("inventory_products as p", "p.id", "i.product_id")
        .where("i.purchase_order_id", order.id)
        .select("i.*", "p.name as product_name", "p.code")
        .orderBy("p.name")
        .orderBy("i.id");
      const pdf = await generatePurchaseOrderPdf({ order: header, items });
      res.set("Cache-Control", "no-store");
      res.set("Content-Type", "application/pdf");
      res.set(
        "Content-Disposition",
        `inline; filename="pedido-de-compra-${order.id}.pdf"`,
      );
      res.send(pdf);
    }),
  );
  router.post(
    "/purchase-orders/automatic",
    modulePermission("inventory_purchase_orders", "create"),
    wrap(async (req, res) =>
      res.status(201).json(await ops.purchase(db, req.user, req.body, true)),
    ),
  );
  router.put(
    "/purchase-orders/:id",
    modulePermission("inventory_purchase_orders", "edit"),
    wrap(async (req, res) =>
      res.json(await ops.editPurchase(db, req.user, req.params.id, req.body)),
    ),
  );
  router.post(
    '/purchase-orders/:id/send',
    modulePermission('inventory_purchase_orders', 'edit'),
    wrap(async (req, res) => res.json(await collaboration.send(db, req.user, req.params.id, req.body))),
  );
  router.post(
    '/purchase-orders/:id/decision',
    modulePermission('inventory_purchase_orders', 'edit'),
    wrap(async (req, res) => res.json(await collaboration.decide(db, req.user, req.params.id, req.body))),
  );
  router.post(
    '/purchase-orders/:id/close',
    modulePermission('inventory_purchase_orders', 'edit'),
    wrap(async (req, res) => res.json(await collaboration.close(db, req.user, req.params.id, req.body))),
  );
  return router;
};
