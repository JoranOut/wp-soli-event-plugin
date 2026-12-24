<?php

/*
  Description: Calendar-subscribe promo block. The promo itself is made of core
  blocks (inner blocks); any link to #agenda-abonneren opens a three-step
  dialog (what / which orchestras / how) that builds a live /ical subscribe URL.
*/
if( ! defined( 'ABSPATH' ) ) exit; // Exit if accessed directly

class SoliBlockCalendarSubscribe {
  const TRIGGER_HASH = 'agenda-abonneren';

  function __construct() {
    add_action('init', array($this, 'registerBlock'));
  }

  function registerBlock() {
    $asset = include plugin_dir_path(__FILE__) . 'build/index.asset.php';

    wp_register_style('block-calendar-subscribe-css', plugin_dir_url(__FILE__) . 'build/index.css', array(), SOLI_EVENT__PLUGIN_VERSION);
    wp_register_script('block-calendar-subscribe-js', plugin_dir_url(__FILE__) . 'build/index.js', $asset['dependencies'], $asset['version'], true);
    wp_register_script('block-calendar-subscribe-frontend', plugin_dir_url(__FILE__) . 'build/frontend.js', array(), SOLI_EVENT__PLUGIN_VERSION, true);

    register_block_type('soli/calendar-subscribe', array(
      'editor_script'   => 'block-calendar-subscribe-js',
      'editor_style'    => 'block-calendar-subscribe-css',
      'render_callback' => array($this, 'theHTML'),
      'supports'        => array(
        'align'   => array('wide', 'full'),
        'html'    => false,
        'spacing' => array('margin' => true),
      ),
      'attributes'      => array(
        'heading'           => array('type' => 'string', 'default' => ''),
        'description'       => array('type' => 'string', 'default' => ''),
        'dialogTitle'       => array('type' => 'string', 'default' => ''),
        'defaultKind'       => array('type' => 'string', 'default' => ''),
        'defaultConcerts'   => array('type' => 'boolean', 'default' => false),
        'defaultCategories' => array('type' => 'array', 'default' => array(), 'items' => array('type' => 'string')),
      ),
    ));

    wp_set_script_translations('block-calendar-subscribe-js', 'soli-event', SOLI_EVENT__PLUGIN_DIR_PATH . 'languages');
  }

  /** Build the /ical query string ('' | '?soort=concerten&categorie=a,b'). */
  private function query($kind, array $slugs) {
    $params = array();
    if ($kind === 'concerts') {
      $params['soort'] = 'concerten';
    } elseif ($kind === 'rehearsals') {
      $params['soort'] = 'repetities';
    }
    if ($slugs) {
      $params['categorie'] = implode(',', $slugs);
    }
    return $params ? '?' . http_build_query($params) : '';
  }

  /** Orchestra categories with published events; all event categories on a site without an orkesten parent. */
  private function categories() {
    $handler    = new \Soli\Events\EventsDatesTableHandler();
    $categories = $handler->getFeedCategories();
    $categories = is_array($categories) ? $categories : array();

    $orkesten = \Soli\Events\OrkestenCategories::ids();
    if ($orkesten) {
      $only = array_values(array_filter($categories, function ($cat) use ($orkesten) {
        return in_array((int) $cat['term_id'], $orkesten, true);
      }));
      if ($only) {
        return $only;
      }
    }
    return $categories;
  }

  private function icon($name) {
    $paths = array(
      'all'        => '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
      'concerts'   => '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
      'rehearsals' => '<path d="M5 21h14L15 3H9z"/><path d="M12 15l5-9"/>',
      'apple'      => '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/>',
      'google'     => '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
      'outlook'    => '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
      'copy'       => '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/>',
      'download'   => '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
    );
    return '<svg class="soli-cal-subscribe__icon" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' . $paths[$name] . '</svg>';
  }

  /** Promo for blocks saved before the promo became inner blocks. */
  private function fallbackPromo($attributes) {
    $heading     = !empty($attributes['heading']) ? $attributes['heading'] : __('Put the agenda in your own calendar', 'soli-event');
    $description = !empty($attributes['description']) ? $attributes['description'] : __('Choose what you want to follow and your calendar app keeps it up to date for you.', 'soli-event');

    ob_start(); ?>
    <div class="soli-cal-subscribe__fallback">
      <h3 class="soli-cal-subscribe__heading"><?php echo esc_html($heading); ?></h3>
      <p class="soli-cal-subscribe__description"><?php echo esc_html($description); ?></p>
      <div class="wp-block-buttons">
        <div class="wp-block-button">
          <a class="wp-block-button__link wp-element-button" href="#<?php echo esc_attr(self::TRIGGER_HASH); ?>"><?php esc_html_e('Add to my calendar', 'soli-event'); ?></a>
        </div>
      </div>
    </div>
    <?php return ob_get_clean();
  }

  function theHTML($attributes, $content = '') {
    wp_enqueue_style('block-calendar-subscribe-css');
    wp_enqueue_script('block-calendar-subscribe-frontend');

    $kind = isset($attributes['defaultKind']) && in_array($attributes['defaultKind'], array('concerts', 'rehearsals'), true)
      ? $attributes['defaultKind']
      : (!empty($attributes['defaultConcerts']) ? 'concerts' : '');
    $default_categories = (isset($attributes['defaultCategories']) && is_array($attributes['defaultCategories']))
      ? array_map('strval', $attributes['defaultCategories'])
      : array();

    $categories = $this->categories();
    $selected   = array();
    foreach ($categories as $cat) {
      if (in_array($cat['slug'], $default_categories, true)) {
        $selected[] = $cat['slug'];
      }
    }

    $base     = home_url('/ical/');
    $cal_name = get_bloginfo('name') . ' - ' . __('Agenda', 'soli-event');
    $url      = $base . $this->query($kind, $selected);
    $webcal   = preg_replace('#^https?://#i', 'webcal://', $url);
    $hrefs    = array(
      'apple'    => $webcal,
      'google'   => 'https://calendar.google.com/calendar/render?cid=' . rawurlencode($webcal),
      'outlook'  => 'https://outlook.live.com/calendar/0/addfromweb?url=' . rawurlencode($url) . '&name=' . rawurlencode($cal_name),
      'download' => $url,
    );

    $id           = wp_unique_id('soli-cal-subscribe-');
    $dialog_title = !empty($attributes['dialogTitle']) ? $attributes['dialogTitle'] : __('Soli in your calendar', 'soli-event');
    $promo        = trim((string) $content) !== '' ? $content : $this->fallbackPromo($attributes);

    $kinds = array(
      ''           => array(__('Everything', 'soli-event'), __('Concerts, rehearsals and other activities', 'soli-event')),
      'concerts'   => array(__('Concerts', 'soli-event'), __('Performances you can come and enjoy', 'soli-event')),
      'rehearsals' => array(__('Rehearsals', 'soli-event'), __('For musicians: rehearsals and other activities without a concert', 'soli-event')),
    );

    $methods = array(
      'apple'    => array('a', __('Apple Calendar', 'soli-event'), __('iPhone, iPad and Mac', 'soli-event')),
      'google'   => array('a', __('Google Calendar', 'soli-event'), __('Also for Android phones', 'soli-event')),
      'outlook'  => array('a', __('Outlook', 'soli-event'), __('Outlook.com and Microsoft 365', 'soli-event')),
      'copy'     => array('button', __('Copy link', 'soli-event'), __('For any other calendar app', 'soli-event')),
      'download' => array('a', __('Download .ics', 'soli-event'), __('One-time file that does not update', 'soli-event')),
    );

    $wrapper = get_block_wrapper_attributes(array('class' => 'soli-cal-subscribe'));

    ob_start(); ?>
    <div <?php echo $wrapper; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- get_block_wrapper_attributes returns escaped output ?>
         data-base="<?php echo esc_attr($base); ?>"
         data-cal-name="<?php echo esc_attr($cal_name); ?>"
         data-trigger="<?php echo esc_attr(self::TRIGGER_HASH); ?>">
      <?php echo $promo; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- rendered inner blocks ?>

      <dialog class="soli-cal-subscribe__dialog" aria-labelledby="<?php echo esc_attr($id); ?>-title"
              data-step-label="<?php echo esc_attr__('Step %1$s of %2$s', 'soli-event'); ?>"
              data-everything-label="<?php echo esc_attr__('All orchestras and groups', 'soli-event'); ?>">
        <div class="soli-cal-subscribe__sheet">
          <header class="soli-cal-subscribe__header">
            <p class="soli-cal-subscribe__step-label"><?php echo esc_html(sprintf(__('Step %1$s of %2$s', 'soli-event'), 1, 3)); ?></p>
            <h2 class="soli-cal-subscribe__title" id="<?php echo esc_attr($id); ?>-title"><?php echo esc_html($dialog_title); ?></h2>
            <button type="button" class="soli-cal-subscribe__close" aria-label="<?php echo esc_attr__('Close', 'soli-event'); ?>">&times;</button>
            <ol class="soli-cal-subscribe__progress" aria-hidden="true">
              <li class="is-active"></li><li></li><li></li>
            </ol>
          </header>

          <section class="soli-cal-subscribe__step" data-step="1">
            <h3 class="soli-cal-subscribe__step-title"><?php esc_html_e('What do you want in your calendar?', 'soli-event'); ?></h3>
            <div class="soli-cal-subscribe__cards" role="radiogroup">
              <?php foreach ($kinds as $value => $labels) : ?>
                <label class="soli-cal-subscribe__card">
                  <input type="radio" name="<?php echo esc_attr($id); ?>-kind" class="soli-cal-subscribe__kind"
                         value="<?php echo esc_attr($value); ?>" <?php checked($kind, $value); ?> />
                  <?php echo $this->icon($value === '' ? 'all' : $value); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- static SVG ?>
                  <span class="soli-cal-subscribe__card-text">
                    <strong><?php echo esc_html($labels[0]); ?></strong>
                    <small><?php echo esc_html($labels[1]); ?></small>
                  </span>
                </label>
              <?php endforeach; ?>
            </div>
          </section>

          <section class="soli-cal-subscribe__step" data-step="2" hidden>
            <h3 class="soli-cal-subscribe__step-title"><?php esc_html_e('Which orchestras and groups?', 'soli-event'); ?></h3>
            <p class="soli-cal-subscribe__step-intro"><?php esc_html_e('Pick one or more. Pick none and you get all of them.', 'soli-event'); ?></p>
            <label class="soli-cal-subscribe__pick soli-cal-subscribe__pick--all">
              <input type="checkbox" class="soli-cal-subscribe__all" <?php checked(empty($selected)); ?> />
              <span><?php esc_html_e('All orchestras and groups', 'soli-event'); ?></span>
            </label>
            <?php if (count($categories) > 8) : ?>
              <input type="search" class="soli-cal-subscribe__search"
                     placeholder="<?php echo esc_attr__('Search…', 'soli-event'); ?>"
                     aria-label="<?php echo esc_attr__('Search orchestras and groups', 'soli-event'); ?>" />
            <?php endif; ?>
            <div class="soli-cal-subscribe__picks">
              <?php foreach ($categories as $cat) : ?>
                <label class="soli-cal-subscribe__pick">
                  <input type="checkbox" class="soli-cal-subscribe__cat" value="<?php echo esc_attr($cat['slug']); ?>"
                         <?php checked(in_array($cat['slug'], $selected, true)); ?> />
                  <span><?php echo esc_html($cat['name']); ?></span>
                </label>
              <?php endforeach; ?>
            </div>
            <p class="soli-cal-subscribe__no-match" hidden><?php esc_html_e('No matches found.', 'soli-event'); ?></p>
          </section>

          <section class="soli-cal-subscribe__step" data-step="3" hidden>
            <h3 class="soli-cal-subscribe__step-title"><?php esc_html_e('How do you want to add it?', 'soli-event'); ?></h3>
            <p class="soli-cal-subscribe__summary"><?php esc_html_e('You follow:', 'soli-event'); ?> <strong class="soli-cal-subscribe__summary-value"></strong></p>
            <ul class="soli-cal-subscribe__methods">
              <?php foreach ($methods as $method => $m) :
                list($tag, $title, $subtitle) = $m; ?>
                <li>
                  <?php if ($tag === 'button') : ?>
                    <button type="button" class="soli-cal-subscribe__method" data-method="<?php echo esc_attr($method); ?>"
                            data-copied-label="<?php echo esc_attr__('Copied!', 'soli-event'); ?>">
                  <?php else : ?>
                    <a class="soli-cal-subscribe__method" data-method="<?php echo esc_attr($method); ?>"
                       href="<?php echo esc_url($hrefs[$method], array('http', 'https', 'webcal')); ?>"
                       <?php echo $method === 'download' ? 'download' : ''; ?>
                       <?php echo in_array($method, array('google', 'outlook'), true) ? 'target="_blank" rel="noopener"' : ''; ?>>
                  <?php endif; ?>
                    <?php echo $this->icon($method); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- static SVG ?>
                    <span class="soli-cal-subscribe__card-text">
                      <strong class="soli-cal-subscribe__method-title"><?php echo esc_html($title); ?></strong>
                      <small><?php echo esc_html($subtitle); ?></small>
                    </span>
                    <span class="soli-cal-subscribe__arrow" aria-hidden="true">&rarr;</span>
                  <?php echo $tag === 'button' ? '</button>' : '</a>'; ?>
                </li>
              <?php endforeach; ?>
            </ul>
            <label class="soli-cal-subscribe__url-label">
              <span><?php esc_html_e('Your personal calendar link', 'soli-event'); ?></span>
              <input type="text" class="soli-cal-subscribe__url" readonly value="<?php echo esc_attr($url); ?>" />
            </label>
            <p class="soli-cal-subscribe__success" role="status" hidden>
              <?php esc_html_e('Done! New dates and changes now appear in your calendar automatically.', 'soli-event'); ?>
            </p>
          </section>

          <footer class="soli-cal-subscribe__footer">
            <button type="button" class="soli-cal-subscribe__back" hidden>&larr; <?php esc_html_e('Back', 'soli-event'); ?></button>
            <button type="button" class="soli-cal-subscribe__next"><?php esc_html_e('Next', 'soli-event'); ?> &rarr;</button>
            <button type="button" class="soli-cal-subscribe__done" hidden><?php esc_html_e('Close', 'soli-event'); ?></button>
          </footer>
        </div>
      </dialog>
    </div>
    <?php return ob_get_clean();
  }

}

$soli_block_calendar_subscribe = new SoliBlockCalendarSubscribe();
