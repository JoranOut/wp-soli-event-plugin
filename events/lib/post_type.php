<?php
namespace Soli\Events;

function soli_events_register_post_type() {
  $labels = array(
    'name' => __('Events', 'soli-event'), // Plural name
    'singular_name' => __('Event', 'soli-event'),   // Singular name
    'add_new' => __('Add Event', 'soli-event'),
    'add_new_item' => __('Add New Event', 'soli-event'),
    'view_item' => __('View Event', 'soli-event'),
    'edit_item' => __('Edit Event', 'soli-event'),
    'insert_into_item' => __('Insert into Event', 'soli-event'),
    'search_items' => __('Search Events', 'soli-event'),
    'not_found' =>  __('No Events Found', 'soli-event'),
  );

  $supports = array(
    'title',
    'editor',
    'excerpt',
    'author',
    'thumbnail',
    'revisions',
    // Required for the REST API to expose registered post meta; the block
    // editor delivers event dates through the soli_event_dates transport meta
    // (see lib/events_save.php), which is silently dropped without this.
    'custom-fields'
  );

  /*
   * The $args parameter holds important parameters for the custom post type
   */
  $args = array(
    'labels' => $labels,
    'description' => __('Events', 'soli-event'), // Description
    'supports' => $supports,
    'taxonomies' => array('category', 'post_tag'), // Allowed taxonomies
    'hierarchical' => false, // Allows hierarchical categorization, if set to false, the Custom Post Type will behave like Post, else it will behave like Page
    'public' => true,  // Makes the post type public
    'show_ui' => true,  // Displays an interface for this post type
    'show_in_menu' => true,  // Displays in the Admin Menu (the left panel)
    'show_in_nav_menus' => true,  // Displays in Appearance -> Menus
    'show_in_admin_bar' => true,  // Displays in the black admin bar
    'menu_position' => 5,     // The position number in the left menu
    'menu_icon' => 'dashicons-calendar',  // The URL for the icon used for this post type
    'can_export' => true,  // Allows content export using Tools -> Export
    'has_archive' => true,  // Enables post type archive (by month, date, or year)
    'exclude_from_search' => false, // Excludes posts of this type in the front-end search result page if set to true, include them if set to false
    'publicly_queryable' => true,  // Allows queries to be performed on the front-end part if set to true
    'capability_type' => 'post', // Allows read, edit, delete like “Post”
    'rewrite' => array('slug' => 'evenement'),
    'show_in_rest' => true
  );

  register_post_type('soli_event', $args); //Create a post type with the slug is ‘product’ and arguments in $args.
}

add_action('init', 'Soli\Events\soli_events_register_post_type', 0);

// The core REST controller follows the single page: a visitor gets no event without a PUBLIC date.
// Collections already need a PUBLIC future date for non-editors (post_type_query.php).
function soli_events_rest_guard_private($response, $handler, $request) {
  if ($response !== null || !in_array($request->get_method(), array('GET', 'HEAD'), true)) {
    return $response;
  }
  if (!preg_match('#^/wp/v2/soli_event/(\d+)$#', $request->get_route(), $m)) {
    return $response;
  }
  $post = get_post((int) $m[1]);
  if ($post && $post->post_type === 'soli_event' && !EventVisibility::visitorMayReadEvent((int) $post->ID)) {
    return new \WP_Error(
      'rest_forbidden',
      __('This event is private.', 'soli-event'),
      array('status' => rest_authorization_required_code())
    );
  }
  return $response;
}
add_filter('rest_request_before_callbacks', 'Soli\Events\soli_events_rest_guard_private', 10, 3);

function modify_post_type_args( $args, $post_type ) {
  if ( 'soli_event' === $post_type) {
    $args['template'] = array(
      array( 'soli/featured-image', array(
        'lock' => array(
          'move' => true,
          'remove' => true
        )
      ) ),
      array( 'soli/create-event', array(
        'align' => 'wide',
        'lock' => array(
          'move' => true,
          'remove' => true
        )
      ) ),
      // You can add more blocks to the template here if needed
    );
//    $args['template_lock'] = 'all'; // Optional: Lock the template to prevent users from removing default blocks
  }
  return $args;
}
add_filter( 'register_post_type_args', 'Soli\Events\modify_post_type_args', 10, 2 );


const SOLI_EVENT_HIDE_IN_CALENDAR_META_KEY = 'soli_event_hide_in_calendar';

// Keeps an event with many dates (weekly rehearsals) out of every view of the calendar block.
add_action('init', 'Soli\Events\soli_event_register_hide_in_calendar_meta');
function soli_event_register_hide_in_calendar_meta() {
  register_post_meta('soli_event', SOLI_EVENT_HIDE_IN_CALENDAR_META_KEY, array(
    'type' => 'boolean',
    'single' => true,
    'default' => false,
    'show_in_rest' => true,
    'auth_callback' => function ($allowed, $meta_key, $post_id) {
      return current_user_can('edit_post', $post_id);
    },
  ));
}
