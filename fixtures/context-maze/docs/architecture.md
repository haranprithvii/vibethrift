# Platform architecture

The platform is arranged into independently deployable product domains. Catalog
search reads from the search index; identity issues short-lived browser sessions;
fulfillment reserves stock before a package label is created; analytics converts
event streams into daily product metrics; notification services render delivery
messages. Domain boundaries are intentionally explicit so operational failures
can be isolated without a full deployment.

All services emit structured events with a request identifier, actor identifier,
and ISO timestamp. The observability collector stores events for fourteen days.
Retention is a platform concern and must not be implemented by individual
feature modules. New services use the shared event envelope and avoid direct
writes to the collector's storage layer.

When initialized through `vibethrift demo init context-maze`, this fixture also
creates 48 unrelated legacy modules. They emulate the ambient code volume of a
small monorepo without affecting the checkout regression task.
