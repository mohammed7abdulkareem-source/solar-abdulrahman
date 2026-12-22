-- All reads, transitions and the backup flow use the checked application
-- routines. Keep ordinary Data API roles denied even if a later policy grants
-- broad access to other records in this schema.
create policy battery_replacement_rpc_only on solar_private.battery_replacements
 as restrictive for all to anon,authenticated using (false) with check (false);
create policy battery_return_rpc_only on solar_private.battery_returns
 as restrictive for all to anon,authenticated using (false) with check (false);

-- Cover references to staff in historical dispatch, cancellation and return logs.
create index battery_dispatcher_history on solar_private.battery_replacements(dispatched_by,dispatched_at);
create index battery_canceller_history on solar_private.battery_replacements(cancelled_by,cancelled_at);
create index battery_receiver_history on solar_private.battery_returns(received_by,received_at);
