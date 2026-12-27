<?php

namespace Soli\Events;

function soli_events_add_admin_view_page() {
  // Add submenu under the 'soli_event' post type menu
  add_submenu_page(
    'edit.php?post_type=soli_event', // Parent slug (links to Events menu)
    __('Calendar View', 'soli-event'),                   // Page title
    __('Calendar View', 'soli-event'),                   // Menu title
    // Read-only view of events the holder can already reach, so it is gated on
    // publish_posts rather than manage_options: authors and editors publish
    // events and need the calendar. publish_posts rather than edit_posts so
    // contributors, who may draft but not publish, stay out along with
    // subscribers.
    'publish_posts',                // Capability required to access
    'soli_event_admin_view',        // Menu slug
    'Soli\Events\soli_events_render_admin_view_page', // Callback function to render the page
    2
  );
}

add_action('admin_menu', 'Soli\Events\soli_events_add_admin_view_page');

function soli_events_render_admin_view_page() {?>
    <div class="wrap">
        <h1><?php echo esc_html__('Calendar View', 'soli-event'); ?></h1>
        <p><?php echo esc_html__('This page displays various calendar views for managing your events.', 'soli-event'); ?></p>

        <!-- Block Container -->
        <div class="block-event-view-calendar alignwide type-week adjustable show-rooms-filter show-category-filter show-hidden-in-calendar"
             data-edit-url="<?php echo esc_url(admin_url('post.php')); ?>"></div>
    </div>
<?php
}

function soli_events_enqueue_admin_view_assets($hook) {
  // Ensure we're only enqueueing on the "Admin View" page
  if ($hook !== 'soli_event_page_soli_event_admin_view') {
    return;
  }

  wp_enqueue_script('block-event-view-calendar-frontend',
    SOLI_EVENT__PLUGIN_DIR_URL . 'events/blocks/event-view-calendar/build/frontend.js',
    array('wp-components', 'wp-element', 'wp-api-fetch', 'wp-i18n'), SOLI_EVENT__PLUGIN_VERSION, true);
  wp_set_script_translations('block-event-view-calendar-frontend', 'soli-event', SOLI_EVENT__PLUGIN_DIR_PATH . 'languages');
  wp_enqueue_style('block-event-view-calendar-frontend-styles',
    SOLI_EVENT__PLUGIN_DIR_URL . 'events/blocks/event-view-calendar/build/index.css',
    array(), SOLI_EVENT__PLUGIN_VERSION);
}

add_action('admin_enqueue_scripts', 'Soli\Events\soli_events_enqueue_admin_view_assets');
