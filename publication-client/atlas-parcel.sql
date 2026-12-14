with areas(id,g) as materialized (values GEOMS), sales as materialized (
select distinct folio_canonical from broward_property_transfer_current where map_eligible and instrument_kind='deed' and verified_flag='V' and consideration_amount>=100000 and recording_date between '2026-09-14' and '2026-12-12' and situs_city='FL'),
parcels as materialized (select parcel_id_normalized pid,property_type t,st_setsrid(st_makepoint(longitude,latitude),4326) pt from broward_parcel_geography where situs_city='FL' and active_or_historical='active'),
tag as materialized (select p.*,s.folio_canonical is not null sold from parcels p left join sales s on s.folio_canonical=p.pid)
select id,count(pt) as plots,count(*) filter(where t='01') h, count(*) filter(where t='01' and sold) s, count(*) filter(where t='00') vr, count(*) filter(where t='10') vc, count(*) filter(where t='40') vi from areas left join tag on pt && g and st_covers(g,pt) group by 1 order by 1
