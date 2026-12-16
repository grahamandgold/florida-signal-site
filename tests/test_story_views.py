"""Location imagery must follow the approved reporting, including corrections."""
from pathlib import Path
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'publication-client'))
import intelligence
import markets
import story_visuals


class StoryViews(unittest.TestCase):
    def setUp(self):
        self.coverage = markets.load()
        place = story_visuals.VIEWS['sw-29']
        self.article = dict(article_id=place['article'], revision_id=place['revision'],
                            canonical_path='/news/' + place['article'] + '/',
                            taxonomy=[dict(kind='county', slug='broward')])

    def test_every_reviewed_image_matches_its_fingerprint_and_credit(self):
        seen = set()
        for slug, v in story_visuals.VIEWS.items():
            with self.subTest(slug=slug):
                if v.get('fallback_market'):
                    article = dict(self.article, revision_id='future')
                else:
                    self.assertNotIn(v['article'], seen)
                    seen.add(v['article'])
                    article = dict(self.article, article_id=v['article'], revision_id=v['revision'])
                view = story_visuals.aerial(article, self.coverage, ROOT)
                self.assertTrue(view['src'].endswith('/' + slug + '.jpg'))
                self.assertIn(str(v['year']), view['credit'])
                self.assertTrue(view['caption'] and view['alt'] and view['url'])

    def test_only_reviewed_places_and_wide_photos_get_the_large_crop(self):
        self.assertEqual(story_visuals.lead_size(self.article, {'context': False}), 'wide')
        self.assertEqual(story_visuals.lead_size(self.article, {'context': True}), 'compact')
        self.assertEqual(story_visuals.lead_size({}, None), 'text')
        for w, h, layout in [(300,300,'compact'), (1200,1800,'compact'), (1200,300,'compact'),
                             (1100,550,'wide'), (1800,1200,'wide'), (None,900,'compact')]:
            with self.subTest(width=w, height=h):
                row = dict(media=[dict(role='photo',width=w,height=h)])
                self.assertEqual(story_visuals.lead_size(row, None), layout)

    def test_correction_retires_targeted_view_and_promo(self):
        def promo(article):
            key = article['article_id']
            view = story_visuals.aerial(article, self.coverage)
            return intelligence.previews({key:article}, self.coverage, {key:view})
        self.assertIn('it-new-plans', promo(self.article))
        for article in [dict(self.article, revision_id='new'), dict(self.article, taxonomy=[])]:
            view = story_visuals.aerial(article, self.coverage)
            self.assertTrue(view['context'])
            self.assertIn('specific site is not pictured', view['caption'])
            self.assertEqual(promo(article), '')
        self.assertEqual(intelligence.previews({}, self.coverage, {}), '')

    def test_no_geographic_leakage_when_expanding(self):
        article = dict(self.article, taxonomy=[dict(kind='county',slug='palm-beach')])
        with self.assertRaisesRegex(ValueError, 'outside released coverage'):
            story_visuals.aerial(article, self.coverage)
        self.coverage['markets'][1]['public'] = True
        self.assertIsNone(story_visuals.aerial(article, self.coverage))
        self.assertIsNone(story_visuals.aerial(dict(article, taxonomy=[]), self.coverage))

    def test_unreviewed_change_fails_release(self):
        with tempfile.TemporaryDirectory() as folder:
            image = Path(folder) / story_visuals.ROOT.lstrip('/') / 'sw-29.jpg'
            image.parent.mkdir(parents=True)
            image.write_bytes(b'other photo')
            with self.assertRaisesRegex(ValueError, 'Unreviewed aerial'):
                story_visuals.aerial(self.article, self.coverage, folder)
