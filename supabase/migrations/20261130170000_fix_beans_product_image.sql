-- Replace generic /images/rice.jpg grain fallback on bean crop listings and historical order items.
update public.products
set
  image = case
    when name ilike '%cowpea%' or name ilike '%white bean%' then '/images/cowpea.jpg'
    else '/images/beans.jpg'
  end,
  gallery = case
    when array_length(gallery, 1) is null or gallery = array['/images/rice.jpg']::text[] then
      array[
        case
          when name ilike '%cowpea%' or name ilike '%white bean%' then '/images/cowpea.jpg'
          else '/images/beans.jpg'
        end
      ]::text[]
    else
      array_replace(
        gallery,
        '/images/rice.jpg',
        case
          when name ilike '%cowpea%' or name ilike '%white bean%' then '/images/cowpea.jpg'
          else '/images/beans.jpg'
        end
      )
  end
where kind = 'crop'
  and (name ilike '%bean%' or name ilike '%oloyin%' or name ilike '%aganyin%')
  and name not ilike '%locust%'
  and name not ilike '%iru%'
  and (image is null or image = '' or image = '/images/rice.jpg');

update public.order_items
set
  image = case
    when title ilike '%cowpea%' or title ilike '%white bean%' then '/images/cowpea.jpg'
    else '/images/beans.jpg'
  end
where kind = 'crop'
  and (title ilike '%bean%' or title ilike '%oloyin%' or title ilike '%aganyin%')
  and title not ilike '%locust%'
  and title not ilike '%iru%'
  and (image is null or image = '' or image = '/images/rice.jpg');
