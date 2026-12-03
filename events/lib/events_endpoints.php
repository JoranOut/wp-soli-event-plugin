<?php

add_action('rest_api_init', 'soli_event_rest_api', 10, 1);
function soli_event_rest_api() {
  buildGETEventsBetweenDates();
  buildGETEventDatesFromEvent();
  buildGETFutureEventsByPageAndItemsPerPage();
  buildGETFeedCategories();
  buildGETOrkestenCategories();
  buildPOSTEventDates();
}

// Categories assigned to published events, for the calendar-subscribe block's
// editor UI. Public read (the same data is server-rendered on the front end).
function buildGETFeedCategories() {
  register_rest_route('soli_event/v1', '/feed-categories', array(
    'methods' => 'GET',
    'permission_callback' => '__return_true', // *always set a permission callback
    'callback' => function () {
      $eventHandler = new \Soli\Events\EventsDatesTableHandler();
      $categories = $eventHandler->getFeedCategories();
      $categories = array_map(function ($cat) {
        return array(
          'id'   => (int) $cat['term_id'],
          'name' => $cat['name'],
          'slug' => $cat['slug'],
        );
      }, is_array($categories) ? $categories : array());
      return new WP_REST_Response($categories, 200);
    },
  ));
}

// Orchestra categories for the calendar block's category filter.
function buildGETOrkestenCategories() {
  register_rest_route('soli_event/v1', '/orkesten-categories', array(
    'methods' => 'GET',
    'permission_callback' => '__return_true', // *always set a permission callback
    'callback' => function () {
      return new WP_REST_Response(\Soli\Events\OrkestenCategories::terms(), 200);
    },
  ));
}

// Longest span GET /events answers in one request. The calendar asks for six weeks at most.
const SOLI_EVENT_MAX_RANGE_DAYS = 366;
const SOLI_EVENT_MAX_ITEMS_PER_PAGE = 100;

function soli_event_rest_invalid_argument() {
  return new WP_Error('rest_invalid_param', __('Invalid request arguments.', 'soli-event'), array('status' => 400));
}

/** Permission callback for routes that take a soli_event {id}. */
function soli_event_rest_event_permission($id, bool $write) {
  $post = get_post((int) $id);
  if (!$post || $post->post_type !== 'soli_event') {
    return new WP_Error('rest_post_invalid_id', __('Invalid event ID.', 'soli-event'), array('status' => 404));
  }
  if (current_user_can('edit_post', $post->ID)) {
    return true;
  }
  if (!$write && $post->post_status === 'publish') {
    return true;
  }
  return new WP_Error('rest_forbidden', __('Sorry, you are not allowed to do that.', 'soli-event'), array('status' => rest_authorization_required_code()));
}

function buildGETEventsBetweenDates() {
  register_rest_route('soli_event/v1', '/events', array(
    'methods' => 'GET',
    'permission_callback' => '__return_true', // *always set a permission callback
    'callback' => function ($request) {
      try {
        $startDate = validateDate($request->get_param('start_date'));
        $endDate = validateDate($request->get_param('end_date'));
      } catch (Exception $e) {
        return soli_event_rest_invalid_argument();
      }

      if ($startDate && $endDate
          && ($endDate < $startDate || $startDate->diff($endDate)->days > SOLI_EVENT_MAX_RANGE_DAYS)) {
        return soli_event_rest_invalid_argument();
      }

      $eventHandler = new \Soli\Events\EventsDatesTableHandler();
      $dates = $eventHandler->getEventsBetweenDates($startDate, $endDate);
      $response = new WP_REST_Response($dates);
      if (!$dates) {
        $response->set_status(204);
      } else {
        $response->set_status(200);
      }
      return $response;
    },
  ));
}

function buildGETEventDatesFromEvent() {
  register_rest_route('soli_event/v1', '/events/(?P<id>\d+)', array(
    'methods' => 'GET',
    'permission_callback' => function ($request) {
      return soli_event_rest_event_permission($request['id'], false);
    },
    'callback' => function ($request) {
      $eventHandler = new \Soli\Events\EventsDatesTableHandler();
      $dates = $eventHandler->getDatesFromEvent($request['id']);
      // Filter workflow-state dates for non-editors (F2): anonymous/subscriber
      // only see PUBLIC/PRIVATE; editors see everything.
      if (is_array($dates)) {
        $dates = \Soli\Events\EventVisibility::maskRows(\Soli\Events\EventVisibility::filterVisibleRows($dates));
      }
      $response = new WP_REST_Response($dates);
      filterAdminNotesFromDatesIfNoPermission($response);
      if (!$dates) {
        $response->set_status(204);
      } else {
        $response->set_status(200);
      }
      return $response;
    },
  ));
}

function buildGETFutureEventsByPageAndItemsPerPage() {
  register_rest_route('soli_event/v1', '/events/future/(?P<page>\d+)/(?P<itemsPerPage>\d+)', array(
    'methods' => 'GET',
    'permission_callback' => '__return_true', // *always set a permission callback
    'args' => array(
      'page' => array(
        'sanitize_callback' => function ($value) {
          return max(1, (int) $value);
        },
      ),
      'itemsPerPage' => array(
        'sanitize_callback' => function ($value) {
          return min(SOLI_EVENT_MAX_ITEMS_PER_PAGE, max(1, (int) $value));
        },
      ),
    ),
    'callback' => function ($request) {
      $eventHandler = new \Soli\Events\EventsDatesTableHandler();
      $onlyConcerts = rest_sanitize_boolean($request->get_param('only_concerts'));
      $events = $eventHandler->getFutureDatesPerPageFromEvent($request['page'], $request['itemsPerPage'], $onlyConcerts);
      $totalEvents = $eventHandler->getTotalFutureEvents($onlyConcerts);
      $totalPages = ceil($totalEvents / $request['itemsPerPage']);

      $response = new WP_REST_Response(array(
        'events' => $events,
        'totalEvents' => $totalEvents,
        'totalPages' => $totalPages,
      ));
      if (!$events) {
        $response->set_status(204);
      } else {
        $response->set_status(200);
      }
      return $response;
    },
  ));
}


/**
 * param: {
 *    id: int
 * }
 * body:
 *  {
 *    dates: {
 *      main: #date,
 *      repeated: [#data]
 *    }
 *  }
 * #date: {
 *  id ?: int,
 *  start_date: date,
 *  end_date: date,
 * }
 */
function buildPOSTEventDates() {
  register_rest_route('soli_event/v1', '/events/(?P<id>\d+)', array(
    'methods' => 'POST',
    'permission_callback' => function ($request) {
      return soli_event_rest_event_permission($request['id'], true);
    },
    'callback' => function ($request) {
      $body = json_decode($request->get_body());
      if (!\Soli\Events\EventsDatesTableHandler::validDatesPayload($body)) {
        return soli_event_rest_invalid_argument();
      }
      // Shared write path with the post-save transport meta, so changes made
      // through this endpoint land in the change log too.
      $dates = \Soli\Events\soli_event_apply_dates($request['id'], $body);
      $response = new WP_REST_Response($dates);
      filterAdminNotesFromDatesIfNoPermission($response);
      if (!$dates) {
        $response->set_status(204);
      } else {
        $response->set_status(200);
      }
      return $response;
    },
  ));
}

/**
 * @throws Exception
 */
function validateDate($date): ?DateTime {
  if (empty($date)) {
    return null;
  }

  $datetime = DateTime::createFromFormat('Y-m-d', $date);

  if ($datetime) {
    // The date string is valid.
    return $datetime;
  } else {
    // The date string is invalid.
    throw new Exception();
  }
}


/**
 * @throws Exception
 */
function validateMonth($date): DateTime {
  if (empty($date)) {
    throw new Exception();
  }

  $datetime = DateTime::createFromFormat('Y-m', $date);

  if ($datetime) {
    // The date string is valid.
    return $datetime;
  } else {
    // The date string is invalid.
    throw new Exception();
  }
}

function filterAdminNotesFromDatesIfNoPermission($response) {
  if (current_user_can('soli_event_admin_notes')) {
    return;
  }

  $data = $response->get_data();
  if (!is_array($data)) {
    return;
  }

  foreach ($data as &$date) {
    if (is_array($date)) {
      unset($date['admin_notes']);
    } elseif (is_object($date)) {
      unset($date->admin_notes);
    }
  }
  unset($date);

  $response->set_data($data);
}
