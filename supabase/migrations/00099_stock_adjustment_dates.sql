-- 00099: Stock changes can be recorded for an earlier day, honestly.
--
-- A delivery recorded a day late used to land on the day it was typed in,
-- so the reports put it on the wrong day. The Adjust Stock form now lets the
-- day be chosen (up to 7 days back, enforced in the app; hand-entered sales
-- already backdate their stock changes the same way).
--
--   created_at   when it happened. Reports and stock history go by this.
--   recorded_at  when it was actually typed in. Set by the database, never
--                by the app, and it can't be changed afterwards, so a
--                backdated change always shows that it was backdated.
--
-- A change dated in the future is refused (a few minutes of slack for a
-- device clock that runs fast).

BEGIN;

ALTER TABLE public.stock_adjustments
  ADD COLUMN IF NOT EXISTS recorded_at timestamptz;

-- Everything so far was recorded when it happened.
UPDATE public.stock_adjustments
SET recorded_at = created_at
WHERE recorded_at IS NULL;

ALTER TABLE public.stock_adjustments
  ALTER COLUMN recorded_at SET DEFAULT now(),
  ALTER COLUMN recorded_at SET NOT NULL;

COMMENT ON COLUMN public.stock_adjustments.created_at IS
  'When the stock change happened. Can be earlier than recorded_at when it was entered late.';
COMMENT ON COLUMN public.stock_adjustments.recorded_at IS
  'When the stock change was actually entered. Set by the database; never changes.';

CREATE OR REPLACE FUNCTION public.tg_stock_adjustment_dates()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.recorded_at := now();
    NEW.created_at := coalesce(NEW.created_at, now());
    IF NEW.created_at > now() + interval '5 minutes' THEN
      -- Plain RAISE (P0001) so the app shows this text as it is.
      RAISE EXCEPTION 'A stock change can''t be dated in the future.';
    END IF;
  ELSE
    NEW.recorded_at := OLD.recorded_at;
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS stock_adjustment_dates ON public.stock_adjustments;
CREATE TRIGGER stock_adjustment_dates
  BEFORE INSERT OR UPDATE ON public.stock_adjustments
  FOR EACH ROW EXECUTE FUNCTION public.tg_stock_adjustment_dates();

COMMIT;
