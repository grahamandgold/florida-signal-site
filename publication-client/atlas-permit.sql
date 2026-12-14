with areas(id,g) as materialized (values GEOMS),
cases as materialized (
select p.permit_number, p.address_normalized a,p.geom pt,case
 when permit_type='New Construction Permit' then 'build'
 when permit_type='Demolition Permit' then 'demo'
 when permit_type='Pool-Spa-Fountain Permit' then 'pool'
 when permit_type='Boatlift-Dock-Seawall-Pile Permit' then 'dock'
 when permit_type in ('Walk-Thru - Re-Roof','Re-Roof Permit') then 'roof'
 when permit_type in ('Walk-Thru - Window and Door','Window and Door Permit') then 'window'
 when permit_type='Alteration Permit' then 'alter'
 when permit_type in ('Addition Permit','Residential Addition Permit') then 'addition'
 when permit_type in ('Shutter Permit','Walk-Thru - Shutters') then 'shutter'
 when permit_type='Generator Permit' then 'generator' end t,
 p.applied_date dt
 from permits p where p.region='FTL' and p.applied_date between '2026-09-14' and '2026-12-12' and coalesce(p.invalid,0)=0),
records as materialized (select a,pt,t,dt from cases where t is not null union all select a,pt,'impact',dt from cases c join accela_details d using(permit_number) where c.t='window' and d.description ilike '%impact%'),
collect as materialized (select id,r.a,r.t from areas left join records r on pt && g and st_covers(g,pt) union all select -1,a,t from records)
, pairs as (
 select id,a,bool_or(t='build') and bool_or(t='demo') as both_filings
 from collect where a is not null group by id,a
)
select id, (select count(*) from pairs p where p.id=c.id and p.both_filings) as paired, count(distinct a) as work,count(distinct a) filter(where t='build') as "build",count(distinct a) filter(where t='demo') as "demo",count(distinct a) filter(where t='pool') as "pool",count(distinct a) filter(where t='dock') as "dock",count(distinct a) filter(where t='roof') as "roof",count(distinct a) filter(where t='window') as "window",count(distinct a) filter(where t='impact') as "impact",count(distinct a) filter(where t='alter') as "alter",count(distinct a) filter(where t='addition') as "addition",count(distinct a) filter(where t='shutter') as "shutter",count(distinct a) filter(where t='generator') as "generator" from collect c group by 1 order by 1
