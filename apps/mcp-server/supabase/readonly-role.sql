-- Run once as an admin. The MCP server connects as this role, so even a bug
-- or a prompt-injected tool call cannot modify data.
create role wms_mcp_ro login password 'CHANGE_ME';
grant usage on schema public to wms_mcp_ro;
grant select on products, inventory, orders, order_items to wms_mcp_ro;
alter role wms_mcp_ro set default_transaction_read_only = on;
alter role wms_mcp_ro set statement_timeout = '5s';

-- Row Level Security is on for these tables (see schema.sql). Without a policy
-- the role gets zero rows and no error, so the chat reports an empty warehouse.
-- This block can be re-run on its own.
drop policy if exists wms_mcp_ro_read on products;
drop policy if exists wms_mcp_ro_read on inventory;
drop policy if exists wms_mcp_ro_read on orders;
drop policy if exists wms_mcp_ro_read on order_items;
create policy wms_mcp_ro_read on products for select to wms_mcp_ro using (true);
create policy wms_mcp_ro_read on inventory for select to wms_mcp_ro using (true);
create policy wms_mcp_ro_read on orders for select to wms_mcp_ro using (true);
create policy wms_mcp_ro_read on order_items for select to wms_mcp_ro using (true);
